# Get a free Arm VM when Oracle says "Out of host capacity"

Busy regions (Ashburn, Phoenix, Frankfurt and others) often have no free Arm capacity when you click **Create**.
Capacity frees up through the day, so this script keeps asking for you. It cycles through every combination of VM
size and availability domain in your home region, one request every 45 seconds, and stops as soon as it gets a VM. It also sets up the network with ports 22, 80
and 443 open, so you can skip step 2 of the [main guide](../README.md).

It runs on your own PC with Node.js and uses Oracle's official SDK. Leave it running; it can take minutes or a few days.

## 1. An SSH key (to log in to the VM)

If you don't already have `~/.ssh/id_ed25519.pub`:

```bash
ssh-keygen -t ed25519
```

Press Enter at each question. You can add a passphrase if you like.

## 2. An Oracle API key (so the script can act for you)

1. In the Oracle console, click your **profile icon** (top right) → **My profile** → **API keys** →
   **Add API key**.
2. Choose **Generate API key pair**, click **Download private key**, then **Add**.
3. Oracle shows a **Configuration file preview**. Copy it.
4. Create the folder `.oci` in your home folder (on Windows: `C:\Users\<you>\.oci`). Move the downloaded `.pem`
   file into it, and save the preview there as a file named `config` (no extension).
5. In `config`, change the `key_file=` line to point to the `.pem` file, e.g.
   `key_file=~/.oci/oracle-api-key.pem`.

Keep this key private. Anyone with it can change your Oracle account. You can delete it from the same page once your VM
exists.

## 3. Run it

From this folder:

```bash
npm install
node create-vm.mjs
```

By default it tries Arm VMs of **2 OCPU / 12 GB**, **1 / 6** and **1 / 4**, in every availability domain, which makes
9 combinations in a three-domain region. Smaller VMs find a slot sooner, and all three are enough for WebWatch. It
only asks each domain for shapes that domain offers.

If 3 full passes find nothing, it narrows down to the options with the best chance: the smallest size (**1 / 4**) in
every domain, plus the AMD micro VM if you added `--micro`. Each of those then comes round about every 2 minutes
instead of every 7. Options:

| Option | Default | |
| --- | --- | --- |
| `--sizes` | `2/12,1/6,1/4` | Arm sizes to try, as OCPUs/GB, most wanted first. Always Free allows 4 OCPUs and 24 GB in total. |
| `--micro` | off | Also try the free AMD `VM.Standard.E2.1.Micro` (1 GB RAM). It's usually available, but too small for WebWatch's headless browser. |
| `--interval` | `45` | Seconds between attempts (minimum 30). Oracle rate-limits free accounts; if it says "too many requests", the script waits longer on its own. |
| `--narrow-after` | `3` | Full passes with no luck before trying only the likeliest options. `0` keeps trying every combination. |
| `--name` | `webwatch` | VM name. The script stops if a VM with this name already exists. |
| `--ssh-key` | `~/.ssh/id_ed25519.pub` | Public key to put on the VM |
| `--boot-gb` | `50` | Disk size, 47–200 GB |
| `--subnet` | *(creates one)* | Use an existing subnet OCID instead |
| `--config` / `--profile` | `~/.oci/config` / `DEFAULT` | Where your API key settings are |

When it succeeds, it prints the VM's IP and the `ssh` command to log in. Then continue with
**step 3** of the [main guide](../README.md) (pick the dashboard address).

You can stop it any time with Ctrl+C and run it again later. It reuses the network it made and never creates a second VM.

## If it stops with an error

- **"Oracle didn't accept your API key"**: recheck step 2. The fingerprint in `config` must match the key on the
  API keys page.
- **`LimitExceeded`**: you're already using your free Arm allowance, e.g. a VM from an earlier try. Check
  **Compute → Instances**.
- **A VCN limit error**: free accounts can have only a few VCNs. Delete unused ones under **Networking → Virtual cloud
  networks** (failed console attempts sometimes leave them behind), or pass `--subnet <ocid>` to use an existing
  public subnet.
