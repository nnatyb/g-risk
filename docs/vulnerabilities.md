*English · [Français](fr/vulnerabilities.md)*

# Weaknesses and vulnerabilities of assets

CYPHER-Risk links what can go wrong with an asset to the risks that depend on it:

- **Usual weaknesses.** A built-in catalog of the weaknesses common assets usually have: an operating system past end of support, default passwords on a printer, an exposed VPN appliance, a single power feed for a site, a supplier with no exit plan… Each weakness names the threats that exploit it and the controls that treat it.
- **Known vulnerabilities.** CVEs and advisories that you import from public databases (CISA KEV, NVD, OSV) or from your scanner. CYPHER-Risk matches them to your assets by product and version.

Everything stays on your server. CYPHER-Risk never downloads anything itself: you download the feeds and upload them.

## 1. Record what each asset is made of

In the asset register, open an asset and fill in **Technology**:

| Field | Example | Used for |
|---|---|---|
| Platform | Windows Server, Apache HTTP Server, FortiOS, SAP… | The usual weaknesses, and vulnerability matching by product family |
| Vendor and product | `apache` / `http_server` | Exact matching, spelled as in the NVD CPE dictionary |
| Version | `2.4.58` | Checking whether the version in use is affected |
| CPE name | `cpe:2.3:a:apache:http_server:2.4.58:*:*:*:*:*:*:*` | The most precise matching |

Only the platform is needed for the usual weaknesses. If nothing is recorded, CYPHER-Risk tries to guess the platform from the asset's name ("File server (Windows Server 2019)") and marks what it finds as *guessed*.

When importing an inventory, the columns *Platform*, *Vendor*, *Product*, *Version* and *CPE* are recognized. Exports include them.

## 2. Link assets to risks

On a risk, **Affected assets → Choose…** lists the assets of the register. For a risk created from a library scenario, the assets of the types the scenario usually affects come first, marked *Suggested*. The assistant reminds you to link them.

Below the assets, **Weaknesses and vulnerabilities** lists, for each linked asset:

- the **known vulnerabilities** that match it: severity, CVSS score, *Exploited* when CISA lists it as exploited in the wild, and how sure the match is:
  - *version*: the version in use is affected;
  - *product*: the product matches but the version could not be checked;
  - *guessed*: the platform was guessed from the asset's name.
- the **usual weaknesses** of its type and platform.

For each item:

| Button | Effect |
|---|---|
| **Applies** | Confirms it. It is added to the methodology's vulnerability field when there is one. |
| **Treat** | Confirms it and adds treatment actions. For a weakness, these are its proposed controls. For a vulnerability, it is an action to apply the fix, due on the CISA due date when it is still ahead. |
| **Not applicable** | Hides it on this risk. |
| **Fixed** | Records that it was fixed. |
| **Reset** | Goes back to *to review*. |

Decisions are kept per risk and per asset, and are included in backups.

## 3. Keep the vulnerability database up to date

Open **Risk library → Vulnerability database**. Administrators and risk managers can import:

| Source | What to download | Notes |
|---|---|---|
| CISA KEV | `known_exploited_vulnerabilities.json` or `.csv` from cisa.gov | Small, updated on working days. Start here: these are the flaws attackers use now. |
| NVD | The yearly or "recent/modified" JSON feeds from nvd.nist.gov, or a saved CVE API 2.0 response | Lists affected products and version ranges. Upload the `.json.gz` file as it is. |
| OSV / GitHub advisories | JSON advisories, or a per-ecosystem ZIP from osv.dev | Open source libraries. |
| Your scanner | A CSV or Excel export with columns such as CVE, vendor, product, version and severity | Columns are recognized from their names (English or French). |

Large files can be uploaded compressed (`.gz` or `.zip`, up to about 140 MB). Importing again updates existing entries. What one source knows is combined with another: an NVD entry also listed by CISA keeps both its affected versions and its *Exploited* flag.

### What happens after an import

1. Every open risk linked to an asset is checked against the vulnerabilities in the file.
2. New matches are recorded on the risk as **New** when they are solid enough:
   - the version in use is affected;
   - or the product is recorded and the vulnerability is high, critical or exploited;
   - or the platform was only guessed but the vulnerability is exploited.
3. The people concerned are alerted, in CYPHER-Risk and by email when it is set up:
   - the risk owner;
   - the treatment owner;
   - the owners of the treatment actions;
   - the owners of the affected assets;
   - the register owners.

   Only people who can open the risk register are told about the risk. An asset owner without access to it is told about the asset only.
4. The risk's assistant shows the new vulnerabilities until someone decides about them.

Already-known matches are not announced again. **Check risks now** runs the same check on demand, for example after you recorded products and versions on many assets. Other matches are still listed on the risk, as *To review*.

## 4. Email notifications

Administrators set up the mail server in **Administration → Email notifications**:

- the server, port and connection security: STARTTLS, TLS or none;
- an optional user name and password;
- the sender address;
- the address of CYPHER-Risk used in links.

**Send a test email** checks the settings before saving them. The password is stored on the server only and never shown again.

Once it is on, every notification is also sent by email to people who have an address in their profile: assignments, mentions, comments, shared registers and new vulnerabilities. Emails are in each person's language, with a link back to the item. Anyone can turn emails off in **My account**. The mail server then appears under *Outbound connections* in **System & requirements**.
