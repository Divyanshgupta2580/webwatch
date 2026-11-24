#!/usr/bin/env node
/**
 * Keeps asking Oracle Cloud for an Always Free Arm VM (VM.Standard.A1.Flex) until it gets one.
 *
 * Free Arm capacity in busy regions comes and goes, so the console often says "Out of host capacity". This tries
 * every availability domain in your home region, waits, and tries again, until a VM is created. Then it waits for the
 * VM to boot and prints its public IP.
 *
 * Also sets up the network if you don't have one yet: a VCN with an internet gateway and a public subnet whose
 * firewall (security list) allows SSH (22), HTTP (80) and HTTPS (443).
 *
 * Needs an Oracle API key in ~/.oci/config (see README.md in this folder). Safe to stop (Ctrl+C) and re-run: it
 * reuses the network it made, and stops at once if a VM with the same name already exists.
 *
 *   npm install
 *   node create-vm.mjs [--ocpus 1] [--memory 6] [--interval 60] [--name webwatch] [--ssh-key ~/.ssh/id_ed25519.pub] [--config ~/.oci/config]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import * as common from "oci-common";
import * as core from "oci-core";
import * as identity from "oci-identity";

// The SDK prints its own note after every failed request; this script reports those itself, more clearly.
for (const level of ["log", "warn", "info"]) {
  const orig = console[level];
  console[level] = (...args) => {
    if (!/^(All retry attempts have exhausted|Request cannot be retried)/.test(String(args[0]))) orig(...args);
  };
}

const SHAPE = "VM.Standard.A1.Flex";
const VCN_NAME = "webwatch-vcn";
const SUBNET_NAME = "webwatch-subnet";

const { values: opt } = parseArgs({
  options: {
    ocpus: { type: "string", default: "1" },
    memory: { type: "string", default: "6" },
    interval: { type: "string", default: "60" }, // seconds between attempts
    name: { type: "string", default: "webwatch" },
    "ssh-key": { type: "string", default: path.join(os.homedir(), ".ssh", "id_ed25519.pub") },
    "boot-gb": { type: "string", default: "50" },
    profile: { type: "string", default: "DEFAULT" },
    config: { type: "string" },
    subnet: { type: "string" },
  },
});

const ocpus = Number(opt.ocpus);
const memoryInGBs = Number(opt.memory);
const intervalSec = Number(opt.interval);
const intervalMs = Math.max(30, intervalSec) * 1000;
const bootGb = Number(opt["boot-gb"]);
if (!Number.isFinite(intervalSec)) fail("--interval must be a number of seconds, e.g. --interval 60.");
if (!(ocpus >= 1 && ocpus <= 4) || !(memoryInGBs >= 1 && memoryInGBs <= 24)) {
  fail("Always Free allows up to 4 OCPUs and 24 GB of memory in total. Try --ocpus 1 --memory 6.");
}
if (!(bootGb >= 47 && bootGb <= 200)) fail("--boot-gb must be between 47 and 200 (Always Free includes 200 GB in total).");

const sshKeyPath = opt["ssh-key"].replace(/^~(?=$|[\\/])/, os.homedir());
if (!fs.existsSync(sshKeyPath)) {
  fail(`No SSH public key at ${sshKeyPath}. Make one with:  ssh-keygen -t ed25519   (then run this again)`);
}
const sshKey = fs.readFileSync(sshKeyPath, "utf8").trim();
if (!/^(ssh-|ecdsa-)/.test(sshKey)) fail(`${sshKeyPath} doesn't look like an SSH public key (it should be the .pub file).`);

let provider;
try {
  provider = new common.ConfigFileAuthenticationDetailsProvider(opt.config, opt.profile);
} catch (e) {
  fail(`Couldn't read your Oracle API key settings (~/.oci/config, profile ${opt.profile}): ${e.message}\nSee README.md in this folder.`);
}
const tenancy = provider.getTenantId(); // the root compartment
const clientOpts = { authenticationDetailsProvider: provider };
// One request per call: this script does its own (slow, polite) retrying.
const noRetry = { retryConfiguration: common.NoRetryConfigurationDetails };
const compute = new core.ComputeClient(clientOpts, noRetry);
const vnet = new core.VirtualNetworkClient(clientOpts);
const idc = new identity.IdentityClient(clientOpts);
for (const c of [compute, vnet, idc]) c.region = provider.getRegion();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleTimeString();
function log(msg) {
  console.log(`[${stamp()}] ${msg}`);
}
function fail(msg) {
  console.error(`\n${msg}\n`);
  process.exit(1);
}

async function existingInstance() {
  const { items } = await compute.listInstances({ compartmentId: tenancy, displayName: opt.name });
  return items.find((i) => !["TERMINATED", "TERMINATING"].includes(i.lifecycleState));
}

async function findImage() {
  const { items } = await compute.listImages({
    compartmentId: tenancy,
    operatingSystem: "Canonical Ubuntu",
    operatingSystemVersion: "24.04",
    shape: SHAPE,
    sortBy: core.requests.ListImagesRequest.SortBy.Timecreated,
    sortOrder: core.requests.ListImagesRequest.SortOrder.Desc,
  });
  const image = items.find((i) => !/minimal/i.test(i.displayName));
  if (!image) fail("Couldn't find an Ubuntu 24.04 Arm image in this region.");
  return image;
}

/** Find or create the VCN, internet gateway, route and public subnet. Returns the subnet id. */
async function ensureNetwork() {
  if (opt.subnet) return opt.subnet;
  const vcns = (await vnet.listVcns({ compartmentId: tenancy, displayName: VCN_NAME })).items.filter(
    (v) => v.lifecycleState === "AVAILABLE",
  );
  let vcn = vcns[0];
  if (vcn) {
    const subnets = (await vnet.listSubnets({ compartmentId: tenancy, vcnId: vcn.id, displayName: SUBNET_NAME })).items;
    const subnet = subnets.find((s) => s.lifecycleState === "AVAILABLE");
    if (subnet) {
      log(`Using the existing network (${VCN_NAME}).`);
      return subnet.id;
    }
  } else {
    log(`Creating a network (${VCN_NAME}) with ports 22, 80 and 443 open…`);
    vcn = (
      await vnet.createVcn({
        createVcnDetails: { compartmentId: tenancy, cidrBlocks: ["10.0.0.0/16"], displayName: VCN_NAME, dnsLabel: "webwatch" },
      })
    ).vcn;
    vcn = (await vnet.createWaiters().forVcn({ vcnId: vcn.id }, core.models.Vcn.LifecycleState.Available)).vcn;
  }

  const igws = (await vnet.listInternetGateways({ compartmentId: tenancy, vcnId: vcn.id })).items;
  let igw = igws.find((g) => g.lifecycleState === "AVAILABLE");
  if (!igw) {
    igw = (
      await vnet.createInternetGateway({
        createInternetGatewayDetails: { compartmentId: tenancy, vcnId: vcn.id, isEnabled: true, displayName: "webwatch-igw" },
      })
    ).internetGateway;
    await vnet
      .createWaiters()
      .forInternetGateway({ igId: igw.id }, core.models.InternetGateway.LifecycleState.Available);
  }

  await vnet.updateRouteTable({
    rtId: vcn.defaultRouteTableId,
    updateRouteTableDetails: {
      routeRules: [
        { destination: "0.0.0.0/0", destinationType: core.models.RouteRule.DestinationType.CidrBlock, networkEntityId: igw.id },
      ],
    },
  });

  const tcp = (port) => ({
    source: "0.0.0.0/0",
    protocol: "6",
    isStateless: false,
    tcpOptions: { destinationPortRange: { min: port, max: port } },
  });
  await vnet.updateSecurityList({
    securityListId: vcn.defaultSecurityListId,
    updateSecurityListDetails: {
      ingressSecurityRules: [
        tcp(22),
        tcp(80),
        tcp(443),
        // Same as Oracle's defaults: lets "packet too big" messages through so connections don't stall.
        { source: "0.0.0.0/0", protocol: "1", icmpOptions: { type: 3, code: 4 } },
        { source: "10.0.0.0/16", protocol: "1", icmpOptions: { type: 3 } },
      ],
      egressSecurityRules: [{ destination: "0.0.0.0/0", protocol: "all", isStateless: false }],
    },
  });

  const subnet = (
    await vnet.createSubnet({
      createSubnetDetails: {
        compartmentId: tenancy,
        vcnId: vcn.id,
        cidrBlock: "10.0.0.0/24",
        displayName: SUBNET_NAME,
        dnsLabel: "public",
        routeTableId: vcn.defaultRouteTableId,
        securityListIds: [vcn.defaultSecurityListId],
      },
    })
  ).subnet;
  await vnet.createWaiters().forSubnet({ subnetId: subnet.id }, core.models.Subnet.LifecycleState.Available);
  log("Network ready.");
  return subnet.id;
}

/**
 * "capacity" = try again later; "throttled" = slow down; "network" = the request never got an answer (the SDK throws a
 * plain object with no statusCode for those, e.g. "fetch failed" or ECONNRESET), try again; anything else is a real problem.
 */
function classify(e) {
  const msg = `${e?.message ?? e} ${e?.cause?.code ?? ""} ${e?.cause?.message ?? ""}`;
  if (/out of (host )?capacity/i.test(msg)) return "capacity";
  if (typeof e?.statusCode !== "number" || e.statusCode < 0) return "network";
  if (e?.statusCode === 429 || /too ?many ?requests/i.test(msg)) return "throttled";
  if (e?.statusCode >= 500) return "capacity"; // Oracle reports capacity problems as 500 InternalError
  return "fatal";
}

async function waitForIp(instanceId) {
  log("Created! Waiting for it to boot…");
  await compute.createWaiters().forInstance({ instanceId }, core.models.Instance.LifecycleState.Running);
  for (let i = 0; i < 30; i++) {
    const { items } = await compute.listVnicAttachments({ compartmentId: tenancy, instanceId });
    const att = items.find((a) => a.lifecycleState === "ATTACHED");
    if (att) {
      const { vnic } = await vnet.getVnic({ vnicId: att.vnicId });
      if (vnic.publicIp) return vnic.publicIp;
    }
    await sleep(10_000);
  }
  return null;
}

async function main() {
  const found = await existingInstance();
  if (found) {
    log(`A VM named "${opt.name}" already exists (${found.lifecycleState}). Nothing to do.`);
    return;
  }
  const region = provider.getRegion().regionId;
  const ads = (await idc.listAvailabilityDomains({ compartmentId: tenancy })).items.map((a) => a.name);
  const image = await findImage();
  const subnetId = await ensureNetwork();

  log(`Region ${region}, ${ads.length} availability domain(s). Image: ${image.displayName}`);
  log(`Asking for ${SHAPE} with ${ocpus} OCPU / ${memoryInGBs} GB every ${intervalMs / 1000}s until it works. Ctrl+C to stop.`);

  // One availability domain per attempt, in turn: Oracle allows free accounts only a few launch requests a minute.
  let delay = intervalMs;
  for (let attempt = 1; ; attempt++) {
    const ad = ads[(attempt - 1) % ads.length];
    const adName = ad.split(":").pop();
    {
      try {
        const { instance } = await compute.launchInstance({
          launchInstanceDetails: {
            compartmentId: tenancy,
            availabilityDomain: ad,
            displayName: opt.name,
            shape: SHAPE,
            shapeConfig: { ocpus, memoryInGBs },
            sourceDetails: { sourceType: "image", imageId: image.id, bootVolumeSizeInGBs: bootGb },
            createVnicDetails: { subnetId, assignPublicIp: true },
            metadata: { ssh_authorized_keys: sshKey },
          },
        });
        log(`Got one in ${adName} on attempt ${attempt}.`);
        const ip = await waitForIp(instance.id);
        console.log(`\n✅ Your VM "${opt.name}" is running${ip ? ` at ${ip}` : ""}.`);
        if (ip) console.log(`   Connect with:  ssh -i "${sshKeyPath.replace(/\.pub$/, "")}" ubuntu@${ip}`);
        console.log("   Next: continue from step 3 of deploy/oracle/README.md.\n");
        process.stdout.write("\x07"); // terminal bell
        return;
      } catch (e) {
        const kind = classify(e);
        if (kind === "fatal") {
          fail(`Oracle refused the request (${e.statusCode ?? "?"} ${e.serviceCode ?? ""}): ${e.message}`);
        }
        if (kind === "throttled") delay = Math.min(delay * 2, 15 * 60_000);
        else delay = Math.max(intervalMs, Math.round(delay * 0.8)); // ease back to the normal pace
        const what = { capacity: "no capacity", throttled: "too many requests", network: `network error (${e?.message ?? e})` }[kind];
        log(`Attempt ${attempt}, ${adName}: ${what}. Next try in ${Math.round(delay / 1000)}s.`);
      }
    }
    // After each pass over the domains, make sure a launch that reported an error didn't create a VM after all.
    if (attempt % ads.length === 0) {
      try {
        if (await existingInstance()) {
          log(`A VM named "${opt.name}" now exists. Check Compute → Instances in the console. Stopping.`);
          return;
        }
      } catch (e) {
        log(`Couldn't check for an existing VM (${e?.message ?? e}); will check again after the next pass.`);
      }
    }
    await sleep(delay);
  }
}

process.on("SIGINT", () => {
  console.log("\nStopped. Run it again any time; it picks up where it left off.");
  process.exit(130);
});

main().catch((e) =>
  fail(
    e?.statusCode === 401
      ? "Oracle didn't accept your API key. Check ~/.oci/config: the user, fingerprint and tenancy must match the key you\n" +
        "added in the console (Profile → API keys), and key_file must point to the private key you downloaded."
      : `Unexpected error: ${e?.message ?? e}`,
  ),
);
