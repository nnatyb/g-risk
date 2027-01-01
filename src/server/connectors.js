// Reads assets from CMDB and ITSM platforms. Read-only: nothing is ever written to the platform, apart from
// opening and closing a session. Each adapter turns the platform's items into the same simple records:
//   { key, name, type, kind, description, owner, custodian, location, status, tags, vendor, product, version,
//     platform, data: { label: value }, relies: [keys], url }
// `key` identifies the item on the platform for good, so a renamed asset stays the same asset here.
import { L } from '../core/i18n.js';
import { connectorById } from '../core/connectors.js';
import { request, basicAuth, OutboundError } from './outbound.js';

const PAGE = 200;
const MAX_PAGES = 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Text of a value, whatever its shape: "x", { name }, { display_value }, { value, label }… */
export function text(v) {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join(', ');
  if (typeof v === 'object') return text(v.display_value ?? v.displayValue ?? v.name ?? v.label ?? v.value ?? v.display ?? v.email ?? '');
  // GLPI sends "&nbsp;" for an empty choice and HTML entities in names.
  return String(v).replace(/&nbsp;/g, ' ').replace(/&#62;|&gt;/g, '>').replace(/&#60;|&lt;/g, '<').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&#38;|&amp;/g, '&').trim();
}
const list = (x) => (Array.isArray(x) ? x : []);
const data = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, text(v)]).filter(([, v]) => v));
const RETIRED = /retir|dispos|decommission|obsolet|absent|stolen|archiv|réform|rebut|hors service|supprim/i;
const PLANNED = /on order|in stock|planned|pending|en stock|commande|prévu|staged|implementation/i;
const lifecycle = (s) => (RETIRED.test(s) ? 'retired' : PLANNED.test(s) ? 'planned' : 'active');

/** The kind of asset, from words such as "Web server" or "Business Service", for platforms with their own classes. */
const TYPE_RULES = [
  [/supplier|vendor|provider|fournisseur|prestataire/, 'supplier'],
  [/switch|router|routeur|firewall|pare-feu|network|réseau|access point|wifi|load balancer|vpn|circuit|netgear/, 'network'],
  [/cloud|saas|azure|aws|subscription/, 'cloud'],
  [/business (process|service)|service métier|processus|process\b/, 'process'],
  [/software|application|logiciel|database|base de données|\bapp\b|licen[cs]e|website|web site/, 'application'],
  [/building|site|room|data ?cent|salle|bâtiment|office\b/, 'site'],
  [/server|serveur|computer|ordinateur|laptop|desktop|workstation|phone|printer|hardware|machine|\bvm\b|virtual|storage|tablet|monitor|imprimante|host|node|device|équipement|rack/, 'hardware'],
  [/person|people|user|employee|team|équipe/, 'people'],
  [/data|information|document|record/, 'information'],
];
export function guessType(words) {
  const s = String(words ?? '').toLowerCase();
  return TYPE_RULES.find(([re]) => re.test(s))?.[1] ?? '';
}

/** The value at "a.b.0.c" in an object. */
export const at = (o, path) => String(path ?? '').split('.').filter(Boolean).reduce((x, k) => (x === null || x === undefined ? undefined : x[k]), o);

// ---------- adapters ----------
const ADAPTERS = {
  // GLPI 9.5 and later, through its REST API (apirest.php).
  glpi({ cfg, http }) {
    const base = /apirest\.php$/.test(cfg.url) ? cfg.url : `${cfg.url}/apirest.php`;
    const app = cfg.appToken ? { 'App-Token': cfg.appToken } : {};
    const DENIED = [400, 401, 403, 404]; // not allowed to read a side table: the assets come without it
    let session = null;
    const get = (path) => http(`${base}/${path}`, { headers: { ...app, 'Session-Token': session } });
    async function* pages(type, params = '') {
      for (let from = 0, n = 0; n < MAX_PAGES; from += PAGE, n++) {
        let r;
        try {
          r = await get(`${type}?range=${from}-${from + PAGE - 1}${params}`);
        } catch (e) {
          if (e.status === 400 && from && /RANGE/i.test(e.body)) return; // the previous page was the last one
          throw e;
        }
        const rows = list(r.json);
        yield rows;
        const total = Number(String(r.headers['content-range'] ?? '').split('/')[1]);
        if (rows.length < PAGE || (total && from + PAGE >= total)) return;
      }
    }
    const names = async (type) => {
      const m = new Map();
      for await (const rows of pages(type)) for (const x of rows) m.set(Number(x.id), text(x.completename ?? x.name));
      return m;
    };
    // Which operating system runs on which item: kept in a table of its own.
    let systems = null;
    const systemsOf = async () => {
      if (systems) return systems;
      systems = new Map();
      try {
        const os = await names('OperatingSystem');
        const version = await names('OperatingSystemVersion');
        for await (const rows of pages('Item_OperatingSystem')) for (const x of rows) systems.set(`${x.itemtype}:${x.items_id}`, { product: os.get(Number(x.operatingsystems_id)) ?? '', version: version.get(Number(x.operatingsystemversions_id)) ?? '' });
      } catch (e) {
        if (!DENIED.includes(e.status)) throw e;
      }
      return systems;
    };
    return {
      async open() {
        session = (await http(`${base}/initSession`, { headers: { ...app, Authorization: `user_token ${cfg.token}` } })).json?.session_token;
        if (!session) throw new OutboundError(L('GLPI did not open a session: check the address and the tokens.'));
      },
      close: () => (session ? get('killSession').catch(() => {}) : null),
      async *items(type) {
        const os = ['Computer', 'NetworkEquipment', 'Phone'].includes(type) ? await systemsOf() : new Map();
        for await (const rows of pages(type, '&expand_dropdowns=true&get_hateoas=false')) {
          yield rows
            .filter((x) => !Number(x.is_deleted) && !Number(x.is_template))
            .map((x) => {
              const sys = os.get(`${type}:${x.id}`);
              const model = text(x.computermodels_id ?? x.networkequipmentmodels_id ?? x.phonemodels_id ?? x.printermodels_id ?? x.peripheralmodels_id).replace(/^0$/, '');
              const maker = text(x.manufacturers_id).replace(/^0$/, '');
              const named = (v) => text(v).replace(/^0$/, '');
              return {
                key: `${type}:${x.id}`,
                name: text(x.name) || text(x.serial),
                description: text(x.comment),
                owner: named(x.users_id),
                custodian: named(x.users_id_tech) || named(x.groups_id_tech),
                location: named(x.locations_id),
                status: lifecycle(named(x.states_id)),
                ...(sys?.product ? { platform: sys.product, product: sys.product, version: sys.version } : type === 'Software' ? { vendor: maker, product: text(x.name) } : { vendor: maker, product: model }),
                data: data({ 'Serial number': x.serial, 'Inventory number': x.otherserial, Model: [maker, model].filter(Boolean).join(' ') }),
                url: `${base.replace(/\/apirest\.php$/, '')}/front/${type.toLowerCase()}.form.php?id=${x.id}`,
              };
            });
        }
      },
      // Applications rely on the items they are made of.
      async relations(classes) {
        const out = [];
        if (!classes.includes('Appliance')) return out;
        try {
          for await (const rows of pages('Appliance_Item')) for (const x of rows) out.push([`Appliance:${x.appliances_id}`, `${x.itemtype}:${x.items_id}`]);
        } catch (e) {
          if (!DENIED.includes(e.status)) throw e;
        }
        return out;
      },
    };
  },

  // ServiceNow, through the Table API.
  servicenow({ cfg, http, filter }) {
    const headers = { Authorization: cfg.username ? basicAuth(cfg.username, cfg.password) : `Bearer ${cfg.password}` };
    const FIELDS = ['sys_id', 'sys_class_name', 'name', 'short_description', 'asset_tag', 'serial_number', 'manufacturer', 'model_id', 'model_number', 'os', 'os_version', 'version', 'vendor', 'owned_by', 'managed_by', 'assigned_to', 'location', 'ip_address', 'install_status', 'operational_status', 'busines_criticality', 'business_criticality', 'environment', 'data_classification'];
    async function* pages(table, query, fields, display) {
      for (let offset = 0, n = 0; n < MAX_PAGES; offset += PAGE, n++) {
        const q = new URLSearchParams({ sysparm_limit: PAGE, sysparm_offset: offset, sysparm_fields: fields.join(','), sysparm_display_value: display, sysparm_exclude_reference_link: 'true', sysparm_query: `${query ? `${query}^` : ''}ORDERBYsys_id` });
        const rows = list((await http(`${cfg.url}/api/now/table/${table}?${q}`, { headers })).json?.result);
        yield rows;
        if (rows.length < PAGE) return;
      }
    }
    return {
      async *items(table) {
        for await (const rows of pages(table, filter, FIELDS, 'true')) {
          yield rows.map((x) => {
            const os = text(x.os);
            return {
              key: text(x.sys_id),
              name: text(x.name),
              kind: text(x.sys_class_name),
              description: text(x.short_description),
              owner: text(x.owned_by) || text(x.assigned_to),
              custodian: text(x.managed_by),
              location: text(x.location),
              classification: text(x.data_classification),
              status: lifecycle(`${text(x.install_status)} ${text(x.operational_status)}`),
              ...(os ? { platform: os, product: os, version: text(x.os_version) } : { vendor: text(x.manufacturer) || text(x.vendor), product: text(x.model_id) || text(x.model_number), version: text(x.version) }),
              // "busines_criticality" is how ServiceNow spells it.
              data: data({ 'Serial number': x.serial_number, 'Inventory number': x.asset_tag, 'IP address': x.ip_address, Model: x.model_id, Environment: x.environment, 'Business criticality': text(x.busines_criticality) || x.business_criticality }),
              url: `${cfg.url}/nav_to.do?uri=${encodeURIComponent(`cmdb_ci.do?sys_id=${text(x.sys_id)}`)}`,
            };
          });
        }
      },
      // "Runs on::Runs": the parent relies on the child.
      async relations() {
        const out = [];
        const kinds = ['Depends on::Used by', 'Runs on::Runs', 'Hosted on::Hosts', 'Virtualized by::Virtualizes', 'Uses::Used by'].map((x) => `type.name=${x}`).join('^OR');
        try {
          for await (const rows of pages('cmdb_rel_ci', kinds, ['parent', 'child'], 'false')) for (const x of rows) out.push([x.parent?.value ?? text(x.parent), x.child?.value ?? text(x.child)]);
        } catch (e) {
          if (![400, 403, 404].includes(e.status)) throw e;
        }
        return out;
      },
    };
  },

  // BMC Helix ITSM and Remedy (AR System REST API).
  bmc({ cfg, http, filter }) {
    let jwt = null;
    const headers = () => ({ Authorization: `AR-JWT ${jwt}` });
    const quote = (s) => `"${String(s).replace(/"/g, '""')}"`;
    async function* pages(form, q, fields) {
      for (let offset = 0, n = 0; n < MAX_PAGES; offset += PAGE, n++) {
        const p = new URLSearchParams({ q, fields: `values(${fields.join(',')})`, limit: PAGE, offset });
        const rows = list((await http(`${cfg.url}/api/arsys/v1/entry/${encodeURIComponent(form)}?${p.toString().replace(/\+/g, '%20')}`, { headers: headers() })).json?.entries).map((x) => x.values ?? {});
        yield rows;
        if (rows.length < PAGE) return;
      }
    }
    const live = `'DatasetId' = ${quote(cfg.dataset || 'BMC.ASSET')} AND ('MarkAsDeleted' = $NULL$ OR 'MarkAsDeleted' = 0)`;
    const FIELDS = ['InstanceId', 'Name', 'ShortDescription', 'Category', 'Type', 'Item', 'Model', 'ManufacturerName', 'VersionNumber', 'SerialNumber', 'TagNumber', 'Site', 'Region', 'OwnerName'];
    return {
      async open() {
        const r = await http(`${cfg.url}/api/jwt/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: '*/*' }, body: new URLSearchParams({ username: cfg.username, password: cfg.password }).toString() });
        jwt = r.text.trim();
        if (!jwt || /[\s<{]/.test(jwt)) throw new OutboundError(L('The AR System server did not give an access token: check the address of the REST API.'));
      },
      close: () => (jwt ? http(`${cfg.url}/api/jwt/logout`, { method: 'POST', headers: { ...headers(), accept: '*/*' } }).catch(() => {}) : null),
      async *items(form) {
        for await (const rows of pages(form, filter ? `${live} AND (${filter})` : live, FIELDS)) {
          yield rows.map((x) => ({
            key: text(x.InstanceId),
            name: text(x.Name),
            kind: [x.Type, x.Item].map(text).filter(Boolean).join(' / '),
            description: text(x.ShortDescription),
            owner: text(x.OwnerName),
            location: [x.Region, x.Site].map(text).filter(Boolean).join(' / '),
            vendor: text(x.ManufacturerName),
            product: text(x.Model) || (/Product|ApplicationSystem/.test(form) ? text(x.Name) : ''),
            version: text(x.VersionNumber),
            data: data({ 'Serial number': x.SerialNumber, 'Inventory number': x.TagNumber, Model: x.Model }),
          }));
        }
      },
      // In a dependency, the destination relies on the source.
      async relations() {
        const out = [];
        try {
          for await (const rows of pages('BMC.CORE:BMC_Dependency', live, ['Source.InstanceId', 'Destination.InstanceId'])) for (const x of rows) out.push([text(x['Destination.InstanceId']), text(x['Source.InstanceId'])]);
        } catch (e) {
          if (![400, 403, 404, 500].includes(e.status)) throw e; // the form cannot be read: the assets come without it
        }
        return out;
      },
    };
  },

  // OpenText UCMDB (HP, then Micro Focus), through its REST API.
  ucmdb({ cfg, http }) {
    const base = /\/rest-api$/.test(cfg.url) ? cfg.url : `${cfg.url}/rest-api`;
    let jwt = null;
    const headers = () => ({ Authorization: `Bearer ${jwt}`, 'content-type': 'application/json' });
    const LAYOUT = {
      node: ['name', 'display_label', 'description', 'data_note', 'discovered_os_name', 'discovered_os_version', 'discovered_vendor', 'discovered_model', 'serial_number', 'primary_dns_name', 'discovered_location'],
      running_software: ['name', 'display_label', 'description', 'data_note', 'vendor', 'product_name', 'version', 'application_version_number'],
      other: ['name', 'display_label', 'description', 'data_note'],
    };
    return {
      async open() {
        jwt = (await http(`${base}/authenticate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: cfg.username, password: cfg.password, clientContext: 1 }) })).json?.token;
        if (!jwt) throw new OutboundError(L('UCMDB did not give an access token: check the user name and password.'));
      },
      async *items(type) {
        const body = JSON.stringify({ nodes: [{ type, queryIdentifier: 'n', visible: true, includeSubtypes: true, layout: LAYOUT[type] ?? LAYOUT.other, attributeConditions: [], linkConditions: [], ids: [] }], relations: [] });
        const first = (await http(`${base}/topologyQuery?chunkSize=1000`, { method: 'POST', headers: headers(), body, timeout: 120000 })).json ?? {};
        const seen = new Set();
        const rows = (cis) =>
          list(cis)
            .filter((x) => x.ucmdbId && !seen.has(x.ucmdbId) && seen.add(x.ucmdbId))
            .map((x) => {
              const p = x.properties ?? {};
              const os = text(p.discovered_os_name);
              return {
                key: x.ucmdbId,
                name: text(p.display_label) || text(p.name) || text(p.primary_dns_name),
                kind: text(x.type),
                type: type === 'node' && /switch|router|firewall|netdevice|access_point|\blb\b/.test(x.type) ? 'network' : undefined,
                description: text(p.description) || text(p.data_note),
                location: text(p.discovered_location),
                ...(os ? { platform: os, product: os, version: text(p.discovered_os_version) } : { vendor: text(p.vendor) || text(p.discovered_vendor), product: text(p.product_name) || text(p.discovered_model), version: text(p.application_version_number) || text(p.version) }),
                data: data({ 'Serial number': p.serial_number, 'DNS name': p.primary_dns_name, Model: p.discovered_model }),
              };
            });
        if (!first.queryResultId) return yield rows(first.cis);
        // A large result comes in numbered parts. The documentation does not say whether the first is 0 or 1.
        const parts = Number(first.numberOfChunks) || 0;
        for (let i = 0; i <= parts; i++) {
          try {
            yield rows((await http(`${base}/topology/result/${encodeURIComponent(first.queryResultId)}/${i}`, { headers: headers(), timeout: 120000 })).json?.cis);
          } catch (e) {
            if ((i === 0 || i === parts) && [400, 404, 500].includes(e.status)) continue;
            throw e;
          }
        }
      },
    };
  },

  // ManageEngine ServiceDesk Plus, API v3.
  sdp({ cfg, http }) {
    const headers = { ...(cfg.edition === 'cloud' ? { Authorization: `Zoho-oauthtoken ${cfg.token}` } : { authtoken: cfg.token }), accept: 'application/vnd.manageengine.sdp.v3+json' };
    const path = cfg.edition === 'onprem' ? 'asset_assets' : 'assets';
    return {
      async *items() {
        for (let start = 1, n = 0; n < MAX_PAGES; start += 100, n++) {
          const input = JSON.stringify({ list_info: { row_count: 100, start_index: start, sort_field: 'name', sort_order: 'asc' } });
          const j = (await http(`${cfg.url}/api/v3/${path}?input_data=${encodeURIComponent(input)}`, { headers })).json ?? {};
          const rows = list(j[path] ?? j.assets ?? Object.values(j).find(Array.isArray));
          yield rows.map((x) => {
            const kind = text(x.product_type) || text(x.module);
            return {
              key: text(x.id),
              name: text(x.name),
              kind,
              type: guessType(`${kind} ${text(x.product)}`),
              owner: text(x.user),
              location: [x.site, x.location].map(text).filter(Boolean).join(' / '),
              status: lifecycle(text(x.state)),
              vendor: text(x.product?.manufacturer) || text(x.vendor),
              product: text(x.product),
              data: data({ 'Serial number': x.serial_number, 'Inventory number': x.asset_tag, 'IP address': x.primary_ip ?? x.ip_address, Department: x.department }),
            };
          });
          if (j.list_info?.has_more_rows === false || rows.length < 100) return;
        }
      },
    };
  },

  // iTop, through webservices/rest.php.
  itop({ cfg, http, filter }) {
    const call = async (op) => {
      const r = await http(`${cfg.url}/webservices/rest.php?version=1.3`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ auth_user: cfg.username, auth_pwd: cfg.password, json_data: JSON.stringify(op) }).toString(),
      });
      const j = r.json ?? {};
      if (j.code) throw new OutboundError(L('iTop refused the request: {error}', { error: String(j.message ?? j.code).slice(0, 200) }), { status: j.code === 1 ? 401 : 400 });
      return Object.values(j.objects ?? {});
    };
    const links = [];
    return {
      async *items(type) {
        for (let page = 1; page < MAX_PAGES; page++) {
          const rows = await call({ operation: 'core/get', class: type, key: `SELECT ${type}${filter ? ` WHERE ${filter}` : ''}`, output_fields: '*', limit: String(PAGE), page: String(page) });
          yield rows.map(({ key, fields: f = {} }) => {
            if (type === 'ApplicationSolution') for (const ci of list(f.functionalcis_list)) links.push([String(key), String(ci.functionalci_id)]);
            if (type === 'BusinessProcess') for (const s of list(f.applicationsolutions_list)) links.push([String(key), String(s.applicationsolution_id)]);
            if (Number(f.virtualhost_id)) links.push([String(key), String(f.virtualhost_id)]);
            const os = text(f.osfamily_name);
            return {
              key: String(key),
              name: text(f.name) || text(f.friendlyname),
              description: text(f.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
              location: text(f.location_name),
              status: lifecycle(text(f.status)),
              ...(os ? { platform: `${os} ${text(f.osversion_name)}`.trim(), product: os, version: text(f.osversion_name) } : { vendor: text(f.brand_name), product: text(f.model_name) }),
              data: data({ 'Serial number': f.serialnumber, 'Inventory number': f.asset_number, 'IP address': f.managementip_name ?? f.managementip, Model: [f.brand_name, f.model_name].map(text).filter(Boolean).join(' '), Organization: f.organization_name, 'Business criticality': f.business_criticity }),
              url: `${cfg.url}/pages/UI.php?operation=details&class=${type}&id=${key}`,
            };
          });
          if (rows.length < PAGE) return;
        }
      },
      relations: async () => links,
    };
  },

  // Jira Service Management Assets (cloud).
  jira({ cfg, http, filter, api = 'https://api.atlassian.com' }) {
    const headers = { Authorization: basicAuth(cfg.username, cfg.token) };
    let workspace = null;
    const names = new Map();
    const attributes = async (typeId) => {
      if (!names.has(typeId)) names.set(typeId, new Map(list((await http(`${api}/jsm/assets/workspace/${workspace}/v1/objecttype/${typeId}/attributes`, { headers })).json).map((x) => [String(x.id), x.name])));
      return names.get(typeId);
    };
    return {
      async open() {
        workspace = (await http(`${cfg.url}/rest/servicedeskapi/assets/workspace`, { headers })).json?.values?.[0]?.workspaceId;
        if (!workspace) throw new OutboundError(L('This Jira site has no Assets workspace, or the account cannot see it.'));
      },
      async *items() {
        for (let start = 0, n = 0; n < MAX_PAGES; start += 100, n++) {
          const j = (await http(`${api}/jsm/assets/workspace/${workspace}/v1/object/aql?startAt=${start}&maxResults=100&includeAttributes=true`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ qlQuery: filter }) })).json ?? {};
          const rows = list(j.values ?? j.objectEntries);
          const out = [];
          for (const x of rows) {
            const byId = await attributes(String(x.objectType?.id));
            const a = {};
            const relies = [];
            for (const v of list(x.attributes)) {
              const name = byId.get(String(v.objectTypeAttributeId)) ?? v.objectTypeAttribute?.name;
              if (!name) continue;
              const values = list(v.objectAttributeValues);
              a[name] = values.map((y) => y.displayValue ?? y.value).join(', ');
              if (/depend|relies|hosted|runs on|dépend|héberg/i.test(name)) for (const y of values) if (y.referencedObject?.id) relies.push(String(y.referencedObject.id));
            }
            const r = recognize(a);
            const kind = text(x.objectType?.name);
            out.push({ ...r, key: String(x.id), name: text(x.label) || r.name, kind, type: guessType(kind), status: lifecycle(r.status ?? ''), relies });
          }
          yield out;
          if (rows.length < 100 || j.isLast === true) return;
        }
      },
    };
  },

  freshservice({ cfg, http }) {
    const headers = { Authorization: basicAuth(cfg.token, 'X') };
    const types = new Map();
    return {
      async open() {
        for (let page = 1; page < 50; page++) {
          const rows = list((await http(`${cfg.url}/api/v2/asset_types?per_page=100&page=${page}`, { headers })).json?.asset_types);
          for (const x of rows) types.set(x.id, text(x.name));
          if (rows.length < 100) break;
        }
      },
      async *items() {
        for (let page = 1; page < MAX_PAGES; page++) {
          const rows = list((await http(`${cfg.url}/api/v2/assets?include=type_fields&per_page=100&page=${page}`, { headers })).json?.assets);
          yield rows.map((x) => {
            // Type fields end with the number of the type: "serial_number_4000012345".
            const f = Object.fromEntries(Object.entries(x.type_fields ?? {}).map(([k, v]) => [k.replace(/_\d{4,}$/, ''), v]));
            const kind = types.get(x.asset_type_id) ?? '';
            const os = text(f.os);
            return {
              key: String(x.display_id ?? x.id),
              name: text(x.name),
              kind,
              type: guessType(kind),
              description: text(x.description),
              status: lifecycle(text(f.asset_state)),
              // Product and vendor come as numbers here: they would say nothing.
              ...(os ? { platform: os, product: os, version: text(f.os_version) } : {}),
              data: data({ 'Serial number': f.serial_number, 'Inventory number': x.asset_tag, 'IP address': f.computer_ip_address ?? f.ip_address, 'Business criticality': x.impact }),
              url: `${cfg.url}/cmdb/items/${x.display_id}`,
            };
          });
          if (rows.length < 100) return;
        }
      },
    };
  },

  snipeit({ cfg, http }) {
    const headers = { Authorization: `Bearer ${cfg.token}` };
    return {
      async *items(type) {
        for (let offset = 0, n = 0; n < MAX_PAGES; offset += PAGE, n++) {
          const j = (await http(`${cfg.url}/api/v1/${type}?limit=${PAGE}&offset=${offset}&sort=id&order=asc`, { headers })).json ?? {};
          // Snipe-IT answers 200 with an error message inside.
          if (j.status === 'error') throw new OutboundError(L('{host} answered with an error {status}. {detail}', { host: new URL(cfg.url).host, status: 200, detail: text(j.messages) }));
          const rows = list(j.rows);
          yield rows.map((x) => ({
            key: `${type}:${x.id}`,
            name: text(x.name) || [text(x.model), text(x.asset_tag)].filter(Boolean).join(' '),
            kind: text(x.category),
            type: type === 'licenses' ? 'application' : guessType(text(x.category)) || 'hardware',
            description: text(x.notes),
            owner: type === 'hardware' ? text(x.assigned_to) : '',
            location: text(x.location) || text(x.rtd_location),
            status: { archived: 'retired', pending: 'planned', deployable: 'planned' }[x.status_label?.status_meta] ?? 'active',
            vendor: text(x.manufacturer),
            product: type === 'licenses' ? text(x.name) : text(x.model),
            data: data({ 'Serial number': x.serial, 'Inventory number': x.asset_tag, Model: x.model }),
            url: `${cfg.url}/${type}/${x.id}`,
          }));
          if (offset + rows.length >= Number(j.total) || !rows.length) return;
        }
      },
    };
  },

  netbox({ cfg, http, filter }) {
    const headers = { Authorization: /^nbt_/.test(cfg.token) ? `Bearer ${cfg.token}` : `Token ${cfg.token}` };
    return {
      async *items(path) {
        for (let offset = 0, n = 0; n < MAX_PAGES; offset += PAGE, n++) {
          const j = (await http(`${cfg.url}/api/${path}/?limit=${PAGE}&offset=${offset}${filter && !path.startsWith('circuits') ? `&${filter}` : ''}`, { headers })).json ?? {};
          const rows = list(j.results);
          yield rows.map((x) => {
            const kind = text(x.role ?? x.device_role);
            const os = text(x.platform);
            return {
              key: `${path}:${x.id}`,
              name: text(x.name) || text(x.display),
              kind,
              type: path.startsWith('circuits') ? 'supplier' : guessType(kind) === 'network' ? 'network' : undefined,
              description: text(x.description) || text(x.comments),
              location: [x.site, x.rack].map(text).filter(Boolean).join(' / '),
              status: { decommissioning: 'retired', planned: 'planned', staged: 'planned', inventory: 'planned' }[x.status?.value] ?? 'active',
              tags: list(x.tags).map(text).join(', '),
              ...(os ? { platform: os, product: os } : { vendor: text(x.device_type?.manufacturer), product: text(x.device_type?.model) }),
              data: data({ 'Serial number': x.serial, 'Inventory number': x.asset_tag, 'IP address': x.primary_ip?.address, Model: x.device_type?.model }),
              relies: x.device?.id && path.startsWith('virtual') ? [`dcim/devices:${x.device.id}`] : [],
              url: `${cfg.url}/${path}/${x.id}/`,
            };
          });
          if (!j.next || !rows.length) return;
        }
      },
    };
  },

  device42({ cfg, http }) {
    const headers = { Authorization: basicAuth(cfg.username, cfg.password) };
    return {
      async *items() {
        for (let offset = 0, n = 0; n < MAX_PAGES; offset += PAGE, n++) {
          const j = (await http(`${cfg.url}/api/1.0/devices/all/?limit=${PAGE}&offset=${offset}`, { headers })).json ?? {};
          const rows = list(j.Devices ?? j.devices);
          yield rows.map((x) => ({
            key: String(x.device_id ?? x.id),
            name: text(x.name),
            kind: text(x.type),
            type: guessType(text(x.type)) === 'network' ? 'network' : undefined,
            description: text(x.notes),
            owner: text(x.customer),
            location: [x.building, x.room, x.rack].map(text).filter(Boolean).join(' / '),
            status: x.in_service === false ? 'retired' : 'active',
            tags: text(x.tags),
            ...(text(x.os) ? { platform: text(x.os), product: text(x.os), version: text(x.osver) } : { vendor: text(x.manufacturer), product: text(x.hw_model) }),
            data: data({ 'Serial number': x.serial_no, 'Inventory number': x.asset_no, 'IP address': list(x.ip_addresses).map((i) => i.ip).join(', '), Model: x.hw_model }),
          }));
          if (offset + rows.length >= Number(j.total_count) || !rows.length) return;
        }
      },
    };
  },

  // Any list in JSON.
  rest({ cfg, http }) {
    const headers = { bearer: { Authorization: `Bearer ${cfg.password}` }, basic: { Authorization: basicAuth(cfg.username ?? '', cfg.password ?? '') }, header: { [cfg.header || 'X-Api-Key']: cfg.password } }[cfg.auth] ?? {};
    const rules = String(cfg.mapping ?? '').split(/\r?\n/).map((l) => l.match(/^\s*(\w+)\s*=\s*(.+?)\s*$/)).filter(Boolean).map((m) => [m[1].toLowerCase(), m[2]]);
    const objects = (v) => Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object';
    const find = (j) => {
      const inside = Object.values(j ?? {});
      const x = cfg.listPath ? at(j, cfg.listPath) : Array.isArray(j) ? j : inside.find(objects) ?? inside.flatMap((v) => (v && typeof v === 'object' ? Object.values(v) : [])).find(objects) ?? inside.find(Array.isArray);
      if (!Array.isArray(x)) throw new OutboundError(L('No list was found in the answer. Say where it is, for example data.items.'));
      return x.filter((v) => v && typeof v === 'object');
    };
    const record = (x) => {
      const r = recognize(x);
      for (const [k, path] of rules) {
        const v = at(x, path);
        if (k === 'relies_on') r.relies = (Array.isArray(v) ? v : String(v ?? '').split(/[;,]/)).map(text).filter(Boolean);
        else if (k === 'serial') r.data['Serial number'] = text(v);
        else if (k === 'ip') r.data['IP address'] = text(v);
        else r[k] = text(v);
      }
      r.kind = r.type ?? '';
      r.type = guessType(r.kind) || undefined;
      r.status = lifecycle(r.status ?? '');
      r.key ||= r.name;
      return r;
    };
    return {
      async *items() {
        let firstKey = null;
        for (let n = 0; n < MAX_PAGES; n++) {
          const u = new URL(cfg.url);
          if (cfg.paging === 'page') u.searchParams.set('page', n + 1);
          if (cfg.paging === 'offset') {
            u.searchParams.set('limit', 100);
            u.searchParams.set('offset', n * 100);
          }
          const rows = find((await http(u.href, { headers })).json).map(record);
          // A platform that ignores the page number would send its first page for ever.
          if (n && rows[0]?.key === firstKey) return;
          if (!n) firstKey = rows[0]?.key;
          yield rows;
          if (!rows.length || !['page', 'offset'].includes(cfg.paging)) return;
        }
      },
    };
  },
};

// Usual names of the properties of an asset, for platforms where everyone names their own.
const KNOWN = [
  ['key', /^(id|key|uuid|guid|sys_?id|asset_?id|ci_?id)$/i],
  ['name', /^(name|nom|hostname|host_?name|display_?name|label|title|asset_?name)$/i],
  ['type', /^(type|class|category|kind|asset_?type|ci_?type|catégorie)$/i],
  ['description', /^(description|comment|comments|notes|summary)$/i],
  ['owner', /^(owner|owned_?by|business_?owner|responsable|propriétaire|assigned_?to|user)$/i],
  ['custodian', /^(custodian|managed_?by|technical_?owner|administrator|support_?group|administrateur)$/i],
  ['location', /^(location|site|building|localisation|emplacement|datacenter|data_?center)$/i],
  ['status', /^(status|state|lifecycle|statut|état)$/i],
  ['classification', /^(classification|sensitivity|confidentiality)$/i],
  ['tags', /^(tags|labels)$/i],
  ['platform', /^(os|operating_?system|platform|os_?name|système_d.exploitation)$/i],
  ['vendor', /^(vendor|manufacturer|brand|publisher|fabricant|éditeur)$/i],
  ['product', /^(product|model|software|produit|modèle)$/i],
  ['version', /^(version|os_?version|release|firmware)$/i],
  ['cpe', /^cpe/i],
];
const KNOWN_DATA = [
  ['Serial number', /^(serial|serial_?(number|no))$/i],
  ['Inventory number', /^(asset_?tag|inventory_?(number|no))$/i],
  ['IP address', /^(ip|ip_?address(es)?|primary_?ip|management_?ip)$/i],
];
function recognize(x) {
  const entries = Object.entries(x).map(([k, v]) => [k.trim().replace(/[\s-]+/g, '_'), v]);
  const pick = (re) => text(entries.find(([k, v]) => re.test(k) && text(v))?.[1]);
  const out = { data: {} };
  for (const [field, re] of KNOWN) if (pick(re)) out[field] = pick(re);
  for (const [label, re] of KNOWN_DATA) if (pick(re)) out.data[label] = pick(re);
  if (out.platform && !out.product) out.product = out.platform;
  return out;
}

// ---------- use ----------
/**
 * Opens a source, hands it to `fn` and closes the session afterwards, whatever happens.
 * `fn` receives { items(classId) → pages of records, relations(classIds) → [key, reliesOnKey][] }.
 */
export async function withSource(source, fn) {
  const def = connectorById.get(source.kind);
  if (!def) throw new OutboundError(L('Unknown platform'));
  const cfg = { ...source.config, url: String(source.config.url ?? '').replace(/\/+$/, '') };
  const http = async (url, opts = {}) => {
    for (let n = 0; ; n++) {
      try {
        return await request(url, { verifyCert: cfg.verifyCert !== false, ...opts });
      } catch (e) {
        // Busy for a moment: wait as asked, at most three times.
        if (![429, 503].includes(e.status) || n >= 3) throw e;
        await sleep(Math.min(60, e.retryAfter || 2 ** n) * 1000);
      }
    }
  };
  const a = ADAPTERS[source.kind]({ cfg, http, filter: String(source.config.filter ?? '').trim(), api: source.api });
  try {
    await a.open?.();
    return await fn({
      async *items(classId) {
        const c = def.classes.find((x) => x.id === classId);
        for await (const page of a.items(classId)) yield page.filter((r) => r.key && r.name).map((r) => ({ ...r, class: classId, type: r.type || c?.type || guessType(r.kind) }));
      },
      relations: async (classIds) => (a.relations ? a.relations(classIds) : []),
    });
  } finally {
    await a.close?.();
  }
}
