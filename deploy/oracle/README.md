# Run WebWatch 24/7 on Oracle Cloud (free)

Oracle Cloud's **Always Free** tier includes an Arm (Ampere A1) VM with up to 4 CPU cores and 24 GB of RAM, at no cost
and with no time limit. That's plenty for WebWatch, including the headless browser. This folder sets it up behind
[Caddy](https://caddyserver.com), which gets a free HTTPS certificate automatically, so you can reach your dashboard
from anywhere with a password.

You'll need about 30 minutes, a credit or debit card (Oracle uses it only to verify you; Always Free resources are
never charged), and an SSH key (the console can make one for you).

## 1. Create the VM

1. Sign up at <https://www.oracle.com/cloud/free/>. Pick your **home region** carefully: it can't be changed, and
   Always Free VMs can only be made there. A region near you is best.
2. In the console go to **Compute → Instances → Create instance**.
   - **Image:** Canonical Ubuntu 24.04 (not the "Minimal" one).
   - **Shape:** Ampere → `VM.Standard.A1.Flex`, **2 OCPUs and 12 GB** memory. That's enough, and it leaves the other
     half of the free allowance spare. Make sure the "Always Free-eligible" tag shows.
   - **Networking:** keep the defaults (new VCN, public subnet, assign a public IPv4 address).
   - **SSH keys:** upload your public key, or let the console generate a pair and download both files.
   - **Boot volume:** the default (about 47 GB) is fine.
3. Click **Create**. If you get **"Out of host capacity"**, try another availability domain in the same form. If
   that keeps failing, let [create-vm](create-vm/README.md) retry for you until a slot frees up. It also does step 2.
4. When it's running, copy its **Public IP address** from the instance page.

## 2. Open ports 80 and 443

Oracle blocks all incoming traffic except SSH by default. On the instance page, click the **subnet** link, then its
**Default Security List** → **Add Ingress Rules**, and add two rules:

| Source CIDR | IP protocol | Destination port |
| --- | --- | --- |
| `0.0.0.0/0` | TCP | `80` |
| `0.0.0.0/0` | TCP | `443` |

(Port 80 is used only to issue the certificate and to redirect to HTTPS.) `setup.sh` opens the same ports in the
VM's own firewall.

## 3. Pick the dashboard address

HTTPS needs a name, not a bare IP. The simplest free option needs no sign-up:
**`<your IP with dashes>.sslip.io`**. For example, IP `129.213.4.5` becomes `129-213-4-5.sslip.io`. `setup.sh`
suggests this for you.

If you'd like a nicer name, use a free [DuckDNS](https://www.duckdns.org) subdomain or your own domain, pointed
(A record) at the VM's public IP.

## 4. Install WebWatch

SSH in (`ubuntu` is the default user on Oracle's Ubuntu images):

```bash
ssh -i path/to/private.key ubuntu@<public-ip>
```

Get the code. While the repository is private, give the VM a read-only **deploy key**:

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 -C webwatch-vm
cat ~/.ssh/id_ed25519.pub
```

On GitHub, go to the repository's **Settings → Deploy keys → Add deploy key**, paste the key, and leave
"Allow write access" **off**. Then:

```bash
git clone git@github.com:JosephWymanCode/webwatch.git ~/webwatch
cd ~/webwatch/deploy/oracle
./setup.sh
```

`setup.sh` installs Docker, opens the firewall, asks for the address, a password (or makes one) and your time zone,
then builds and starts everything. The first build takes a few minutes. When it's done, open
`https://<your address>`, enter any username, and use your password.

> Your password is in `deploy/oracle/.env` on the VM if you forget it. After 10 wrong passwords, an address is
> locked out for 15 minutes.

## 5. Notifications on a server

The VM has no screen, so **desktop pop-ups won't appear**. Set up one of these in **Notifications** instead:

- **Browser / phone push.** Open the dashboard on your phone or PC and turn on notifications. It works now because
  the dashboard is on HTTPS. On an iPhone, first tap **Share → Add to Home Screen** and open WebWatch from there.
- **ntfy** (free phone app, no account), **Discord**, **Telegram**, **email**, or **SMS**.

## Moving your existing data from your PC

Your sites, products and history live in WebWatch's `data` folder. Stop WebWatch on your PC, then copy the folder over
(run this from the WebWatch folder on your PC):

```bash
scp -i path/to/private.key -r data/* ubuntu@<public-ip>:~/webwatch/data/
```

Then, on the VM: `cd ~/webwatch/deploy/oracle && sudo docker compose restart webwatch`.

Or use **Settings → Export settings** on the PC and **Import** in the new dashboard. That copies your sites and
settings, but not their history.

Don't keep both copies running: you'd get every alert twice.

## Everyday commands

Run these from `~/webwatch/deploy/oracle` on the VM:

```bash
./update.sh                          # get the latest version and restart (data and settings are kept)
sudo docker compose logs -f webwatch # watch WebWatch's log
sudo docker compose logs caddy       # HTTPS / certificate problems
sudo docker compose restart          # restart everything
sudo docker compose down             # stop
```

**Backups:** everything is in `~/webwatch/data`. Copy it off the VM now and then, for example with
`scp -r ubuntu@<public-ip>:~/webwatch/data ./webwatch-backup` from your PC.

## Things to know about the free tier

- **Idle reclaim is handled for you.** Oracle may stop Always Free VMs that stay almost idle (under 20% CPU, network
  *and* memory use) for 7 days. Since all three must be low, keeping one of them up is enough. The `keepalive`
  container keeps memory use at about 25% of the VM's RAM. It uses no CPU, holds only what WebWatch isn't already
  using, and lets go as WebWatch needs more. Change the level with `KEEPALIVE_PERCENT` in `.env` (keep it above 20).
  - Check it's working with `sudo docker compose logs keepalive`, or the instance's **Monitoring** tab in the console
    (memory utilization should sit around 25%). That chart relies on the Oracle Cloud Agent's **Compute Instance
    Monitoring** plugin, which is on by default. Leave it on.
  - For extra safety you can also upgrade the account to **Pay As You Go** (Billing → Upgrade), which isn't subject to
    idle reclaim. Always Free resources stay free after upgrading. Set a $1 budget alert so you'd hear about any charge.
- **Keep within the free limits.** In total that's 4 Arm OCPUs, 24 GB RAM, and 200 GB of block storage. Don't add
  paid shapes or extra volumes.
- **Your IP stays the same** while the VM exists. If you delete and recreate it, update your address (or DuckDNS) and
  re-run `setup.sh` after editing `WEBWATCH_DOMAIN` in `.env`.

## Troubleshooting

- **The page doesn't load at all.** Check both firewalls: the security list rules from step 2, and
  `sudo iptables -L INPUT -n | head` on the VM (ports 80 and 443 should be ACCEPT above the REJECT line).
- **Certificate errors in `docker compose logs caddy`.** The address must resolve to this VM's IP
  (`nslookup <address>`), and port 80 must be reachable from the internet. If sslip.io hits Let's Encrypt's
  rate limits, switch to a DuckDNS name.
- **"Set WEBWATCH_PASSWORD" or "Set WEBWATCH_DOMAIN" when starting.** `.env` is missing or incomplete. Run
  `./setup.sh` again, or edit `.env` (see `.env.example`).
