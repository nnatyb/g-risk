*English · [Français](fr/assets.md)*

# Asset registers and the asset-based approach

Many methods start risk analysis from what the organization values: ISO/IEC 27005, EBIOS Risk Manager (business values and supporting assets), MEHARI, OCTAVE Allegro and OCTAVE-S (critical assets), NIST SP 800-30. CYPHER-Risk supports this with **asset registers**, kept apart from risk registers so that one inventory can serve several risk registers.

## 1. Create or import the inventory

Open **Asset registers** in the sidebar, then **+ New asset register** (risk managers and administrators). Start with an empty register, an import, or an example (a small online shop).

Each asset has:

| Property | Notes |
| --- | --- |
| Reference | `A-001`, `A-002`… given automatically, or your own (CMDB id, asset tag). Unique in the register. |
| Name, description | |
| Type | Information, business process, application, hardware, network, cloud service, site, people, supplier. Editable in Settings. |
| Primary or supporting | **Primary** assets are what must be protected (information, processes). **Supporting** assets are what they rely on. The type suggests the category. |
| Owner, custodian, location, classification, status, tags | Status: in use, planned or retired (retired assets are left out of coverage figures). |
| Value | One value per criterion, on the register's scale: by default Confidentiality, Integrity and Availability, rated Low, Moderate, High or Very high. |
| Relies on | The supporting assets it needs: the application behind a process, the server behind the application. |
| More information | Your own columns (serial number, hosting, contract end…). |

### From your CMDB or ITSM platform

**Connect a platform** (administrators) fills the register from GLPI, ServiceNow, BMC Remedy, UCMDB and others, and keeps it up to date. See [integrations.md](integrations.md).

### Importing

**Import…** accepts:

- **CSV**, separated by commas, semicolons or tabs, UTF-8 or the Windows encoding Excel uses;
- **Excel workbooks (.xlsx)**, first sheet;
- **JSON** exported by CYPHER-Risk, or a plain list of objects.

The first row holds the column names. CYPHER-Risk suggests what each column is (it recognizes usual English and French names such as *Asset ID*, *Hostname*, *Propriétaire*, *C / I / A* or *D*), and you can change each choice. Columns you do not map can become "more information" fields.

- Types are matched by name; unknown types are added to the register settings.
- Values can be numbers (`1`–`4`) or words (`High`, `élevé`, `critical`…).
- *Relies on* lists references or names separated by `;` or `,`.
- With **Update**, a row whose reference or name matches an existing asset updates it: only the columns in the file change. Other rows are added.
- Up to 5 000 rows and 20 MB per file. Nothing is saved until you confirm, and a summary lists every row that needs checking.

**Export…** gives a CSV (opens in Excel and can be imported back) or a JSON file. **Download a template** in the import window gives an empty CSV with the expected columns.

## 2. Value the assets: inheritance

Value the primary assets. A supporting asset is worth at least as much as everything that relies on it, directly or through a chain: if *Customer data* is Very high in confidentiality and relies on the *CRM*, which relies on *Cloud hosting*, both the CRM and the hosting are Very high in confidentiality. The table shows inherited values in italics, and the asset page says where they come from. Circular dependencies are ignored.

**Criticality** is the highest value over the criteria.

## 3. Link a risk register

A risk register works from one asset register (several risk registers can share the same one):

- when creating the risk register, choose **Asset register (optional)**; or
- in the risk register's **Settings**, choose the **Asset register**; or
- from the asset register's **Risk analysis** tab, **+ New risk register for these assets**.

Changing the link later removes the existing links between that register's risks and assets.

## 4. Assess risks asset by asset

In the asset register, tick the assets and choose **Assess risks…**:

1. choose the risk register;
2. pick threats: CYPHER-Risk pre-selects those usually relevant to the selected asset types, from a catalog of 18 generic threats inspired by ISO/IEC 27005, EBIOS RM and MEHARI. Add your own, one per line;
3. choose **one risk per asset and threat** (the detailed approach) or **one risk per threat** for a group of similar assets;
4. keep **Pre-fill the inherent impact** to rate the impact from the assets' values.

CYPHER-Risk creates draft risks:

- the title is *threat – assets*, and the risk is linked to the assets;
- the methodology's fields are filled in: the asset, the threat, and for EBIOS RM the business value and supporting assets, found through dependencies;
- the inherent impact is suggested from the highest value of the criteria the threat harms (a data leak harms confidentiality, an outage availability). Where the methodology rates impact per criterion (ISO/IEC 27005, MEHARI…), each criterion is rated separately; the asset scale is mapped onto the methodology's scale. Quantitative factors (FAIR loss amounts) are left to you;
- likelihood, treatment and residual risk are left to you. A pair already assessed is skipped, so you can run it again safely.

In a risk, the **Affected assets** list links the risk to assets by hand, and **Fill from assets** fills the empty fields and impact the same way.

## 5. Follow coverage

- **Risk analysis** tab: share of assets assessed, critical assets without any risk, assets with a risk above the risk appetite, unvalued assets, and a criticality × risk level table.
- **Mind map** tab: primary and supporting assets by type, with their risks. Red: a risk above appetite. Amber: a critical asset without any risk.
- In the risk register: an **Assets** column and filter, and an **Assets** card on the overview.
- Reports include an **Assets** section and each risk's assets; the CSV export has an **Assets** column.

Risks are only shown to people who can open the risk register they belong to.

## Access

Asset registers are shared like risk registers, from their **People** tab:

| Role | Can |
| --- | --- |
| Viewer | read the assets, comment |
| Contributor | add assets, edit the assets they own or added, create draft risks in risk registers where they are contributor or above |
| Editor | edit and delete every asset, import, change the settings |
| Owner | share and delete the asset register |

Backups made from **Administration → Backup** include asset registers, assets, dependencies and the links from risks.

## For methodology authors

A methodology field can say what to fill it with, with `fill`: see [methodology-spec.md](methodology-spec.md#fields).
