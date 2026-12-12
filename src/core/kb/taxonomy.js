// Knowledge base: the taxonomy every scenario and control refers to.
//
// - CATEGORIES: risk categories, informed by ISO 31000, COSO ERM and the security methods. Each has
//   identification prompts: the questions a facilitator asks to bring risks of that kind to light.
// - DOMAINS: domains of activity (sectors). Each names the categories that weigh most there and the
//   regulations and standards usually in scope. "general" applies to every organization.
// - RISK_SOURCES: who or what causes a risk, with how each methodology classifies it.
// - CONTROL_TYPES / CONTROL_NATURES / STRATEGIES: how controls act.
//
// Shared by the server and the browser. Labels are English keys, translated with t().
import { N_ } from '../i18n.js';

export const CATEGORIES = [
  {
    id: 'strategic',
    label: N_('Strategic'),
    icon: '♜',
    description: N_('Threats to the organization’s direction, business model and competitive position.'),
    prompts: [
      N_('Which assumptions in our strategy would hurt most if they turned out wrong?'),
      N_('Which competitors, technologies or new entrants could take our customers?'),
      N_('How dependent are we on a few customers, products or markets?'),
      N_('Which major decisions (investments, acquisitions, partnerships) are under way?'),
    ],
  },
  {
    id: 'operational',
    label: N_('Operations & processes'),
    icon: '⚙',
    description: N_('Failures of day-to-day processes, capacity, quality of execution and internal controls.'),
    prompts: [
      N_('Which processes, if interrupted for a day, would stop revenue or harm customers?'),
      N_('Where do we rely on manual steps, spreadsheets or a single person?'),
      N_('Where have errors, backlogs or complaints happened in the last year?'),
      N_('Which processes changed recently or will change soon?'),
    ],
  },
  {
    id: 'financial',
    label: N_('Financial'),
    icon: '¤',
    description: N_('Liquidity, credit, market, funding and financial reporting risks.'),
    prompts: [
      N_('What would happen to cash if our largest customer paid three months late?'),
      N_('Which currency, interest-rate or commodity movements affect our margins?'),
      N_('Which financial figures rely on estimates, manual adjustments or complex models?'),
      N_('How long could we operate if revenue dropped by a third?'),
    ],
  },
  {
    id: 'compliance',
    label: N_('Legal & compliance'),
    icon: '⚖',
    description: N_('Breaches of laws, regulations, licences, contracts and internal policies.'),
    prompts: [
      N_('Which laws, regulations and licences apply to what we do, and who tracks changes?'),
      N_('Which contracts carry penalties, unlimited liability or strict service levels?'),
      N_('Where would a regulator or auditor find gaps today?'),
      N_('Which upcoming regulations will require changes to our products or processes?'),
    ],
  },
  {
    id: 'cyber',
    label: N_('Cyber & information security'),
    icon: '⛨',
    description: N_('Attacks and security failures affecting the confidentiality, integrity or availability of information and systems.'),
    prompts: [
      N_('Which information would harm us most if it were stolen, altered or made unavailable?'),
      N_('Who could want to attack us, and what would they be after?'),
      N_('Which systems are exposed to the internet or reachable by suppliers?'),
      N_('How quickly would we detect and contain an intruder?'),
    ],
  },
  {
    id: 'privacy',
    label: N_('Data protection & privacy'),
    icon: '◉',
    description: N_('Unlawful or unfair processing of personal data and harm to the people it concerns.'),
    prompts: [
      N_('Which personal data do we hold, why, for how long, and where is it?'),
      N_('Is any processing sensitive (health, children, biometrics, profiling, monitoring)?'),
      N_('Which suppliers or countries receive personal data?'),
      N_('Could we answer a data subject request or report a breach within the legal deadlines?'),
    ],
  },
  {
    id: 'technology',
    label: N_('IT & technology'),
    icon: '▣',
    description: N_('Outages, failures, obsolescence and change problems in systems and infrastructure.'),
    prompts: [
      N_('Which systems have no tested backup, failover or support contract?'),
      N_('Which technology is end of life, unsupported or understood by only one person?'),
      N_('What went wrong in the last major changes or migrations?'),
      N_('Is capacity growing faster than the infrastructure?'),
    ],
  },
  {
    id: 'third-party',
    label: N_('Third parties & supply chain'),
    icon: '⇄',
    description: N_('Dependence on suppliers, outsourcers, cloud providers and partners, and failures in their chain.'),
    prompts: [
      N_('Which suppliers could stop our operations if they failed tomorrow?'),
      N_('Which suppliers hold our data or have access to our systems?'),
      N_('Where do we have a single source, or a supplier concentrated in one region?'),
      N_('How would we exit a critical supplier, and how long would it take?'),
    ],
  },
  {
    id: 'people',
    label: N_('People & culture'),
    icon: '☺',
    description: N_('Skills, key people, workload, conduct and culture.'),
    prompts: [
      N_('Which knowledge sits with one person only?'),
      N_('Where are turnover, vacancies or overtime high?'),
      N_('Do people feel safe raising problems and mistakes?'),
      N_('Which roles are hard to recruit for in our market?'),
    ],
  },
  {
    id: 'hse',
    label: N_('Health, safety & environment'),
    icon: '⛑',
    description: N_('Harm to workers, the public or the environment from activities, sites and products.'),
    prompts: [
      N_('Which tasks could seriously injure someone (height, energy, machinery, vehicles, chemicals)?'),
      N_('What near misses have been reported, and what happened afterwards?'),
      N_('Which substances, emissions or waste could escape and harm the environment?'),
      N_('Would everyone know what to do in a fire, spill or medical emergency?'),
    ],
  },
  {
    id: 'physical',
    label: N_('Physical security & facilities'),
    icon: '⌂',
    description: N_('Intrusion, theft, damage and failures of buildings and their utilities.'),
    prompts: [
      N_('Who can enter our sites and sensitive rooms, and how do we know?'),
      N_('Which sites are exposed to flood, fire, storms or civil unrest?'),
      N_('What happens if power, cooling or water fails at a key site?'),
      N_('Which valuable items could be stolen?'),
    ],
  },
  {
    id: 'fraud',
    label: N_('Fraud & misconduct'),
    icon: '⚠',
    description: N_('Deliberate deception for gain by insiders or outsiders, bribery and corruption.'),
    prompts: [
      N_('Where could someone move money, goods or data without a second person checking?'),
      N_('Which payments or supplier changes are requested by email or phone?'),
      N_('Where do employees deal with public officials or give gifts and hospitality?'),
      N_('Which incentives could push people to misreport results?'),
    ],
  },
  {
    id: 'reputational',
    label: N_('Reputation & stakeholders'),
    icon: '★',
    description: N_('Loss of trust among customers, investors, employees, regulators or the public.'),
    prompts: [
      N_('What headline about us would do the most damage?'),
      N_('Which of our practices would we not want to see on social media?'),
      N_('How do customers and employees currently talk about us?'),
      N_('Which partners’ behaviour could reflect on us?'),
    ],
  },
  {
    id: 'project',
    label: N_('Projects & change'),
    icon: '↗',
    description: N_('Delivery risks of projects, programmes and transformations: scope, time, cost and benefits.'),
    prompts: [
      N_('Which projects are critical to this year’s objectives?'),
      N_('Are requirements, budget and timeline realistic and agreed?'),
      N_('Which dependencies on other teams or suppliers could delay delivery?'),
      N_('How will we know early that a project is going off track?'),
    ],
  },
  {
    id: 'continuity',
    label: N_('Business continuity & crisis'),
    icon: '⟲',
    description: N_('Major disruptions and the ability to keep critical activities going and recover.'),
    prompts: [
      N_('What are our most time-critical activities and how long can each be stopped?'),
      N_('Could we work if a main site, system or supplier were unavailable for a week?'),
      N_('Has the continuity plan been tested in the last year?'),
      N_('Who decides and communicates in a crisis?'),
    ],
  },
  {
    id: 'product',
    label: N_('Product & service quality'),
    icon: '◇',
    description: N_('Defects, failures and safety issues in products and services delivered to customers.'),
    prompts: [
      N_('Which product or service failures would harm customers or users?'),
      N_('Where do defects come from: design, suppliers, manufacturing or delivery?'),
      N_('Could we trace and recall a faulty batch quickly?'),
      N_('What do complaints and returns tell us?'),
    ],
  },
  {
    id: 'esg',
    label: N_('Climate & sustainability'),
    icon: '♧',
    description: N_('Physical and transition climate risks, environmental footprint and social responsibility.'),
    prompts: [
      N_('Which sites and suppliers are exposed to heat, drought, floods or storms?'),
      N_('How would carbon pricing or new disclosure rules affect our costs and products?'),
      N_('Could our supply chain involve forced labour or serious environmental harm?'),
      N_('Which sustainability commitments have we made publicly, and are we on track?'),
    ],
  },
  {
    id: 'ai',
    label: N_('AI & emerging technology'),
    icon: '✦',
    description: N_('Risks from developing, buying or using artificial intelligence and other new technologies.'),
    prompts: [
      N_('Where do we use AI, including tools staff adopted on their own?'),
      N_('Which decisions about people are made or supported by models?'),
      N_('What data do we send to external AI services?'),
      N_('Who checks that model outputs are accurate, fair and explainable?'),
    ],
  },
];

export const DOMAINS = [
  {
    id: 'general',
    label: N_('Any organization'),
    description: N_('Risks most organizations face, whatever their sector.'),
    focus: ['strategic', 'operational', 'financial', 'compliance', 'cyber', 'people', 'third-party', 'continuity'],
    standards: ['ISO 31000', 'COSO ERM', 'ISO/IEC 27001', 'ISO 22301', 'NIST CSF 2.0'],
  },
  {
    id: 'finance',
    label: N_('Banking, insurance & financial services'),
    description: N_('Banks, insurers, payment and investment firms, fintechs.'),
    focus: ['financial', 'fraud', 'compliance', 'cyber', 'third-party', 'technology', 'ai', 'reputational'],
    standards: ['DORA', 'Basel III', 'Solvency II', 'PCI DSS', 'AML directives', 'SOX', 'NIST CSF 2.0'],
  },
  {
    id: 'healthcare',
    label: N_('Healthcare & life sciences'),
    description: N_('Hospitals, clinics, laboratories, pharmaceutical and medical device companies.'),
    focus: ['hse', 'privacy', 'cyber', 'product', 'compliance', 'continuity', 'people', 'third-party'],
    standards: ['HIPAA', 'GDPR (health data)', 'ISO 13485', 'ISO 14971', 'IEC 62304', 'GxP', 'NIS2'],
  },
  {
    id: 'manufacturing',
    label: N_('Manufacturing & industry'),
    description: N_('Factories, process industries and industrial control systems.'),
    focus: ['hse', 'product', 'third-party', 'operational', 'cyber', 'esg', 'physical', 'continuity'],
    standards: ['ISO 9001', 'ISO 45001', 'ISO 14001', 'IEC 62443', 'IATF 16949', 'NIS2'],
  },
  {
    id: 'energy',
    label: N_('Energy & utilities'),
    description: N_('Power, gas, water and other critical infrastructure operators.'),
    focus: ['hse', 'continuity', 'cyber', 'compliance', 'physical', 'esg', 'operational', 'third-party'],
    standards: ['IEC 62443', 'NERC CIP', 'NIS2', 'ISO 55001', 'ISO 45001', 'ISO 14001'],
  },
  {
    id: 'public',
    label: N_('Public sector'),
    description: N_('Government bodies, agencies and local authorities.'),
    focus: ['compliance', 'reputational', 'cyber', 'privacy', 'continuity', 'project', 'fraud', 'people'],
    standards: ['NIS2', 'GDPR', 'ISO/IEC 27001', 'ISO 22301', 'NIST SP 800-53'],
  },
  {
    id: 'retail',
    label: N_('Retail & e-commerce'),
    description: N_('Shops, online stores, marketplaces and consumer brands.'),
    focus: ['cyber', 'fraud', 'third-party', 'privacy', 'reputational', 'operational', 'strategic', 'product'],
    standards: ['PCI DSS', 'GDPR', 'Consumer protection law', 'ISO/IEC 27001'],
  },
  {
    id: 'tech',
    label: N_('Technology & software'),
    description: N_('Software publishers, SaaS and IT service providers.'),
    focus: ['cyber', 'technology', 'privacy', 'ai', 'third-party', 'people', 'strategic', 'compliance'],
    standards: ['ISO/IEC 27001', 'SOC 2', 'NIST SSDF', 'ISO/IEC 42001', 'EU AI Act', 'GDPR'],
  },
  {
    id: 'education',
    label: N_('Education & research'),
    description: N_('Schools, universities and research institutes.'),
    focus: ['privacy', 'cyber', 'people', 'reputational', 'compliance', 'financial', 'hse', 'continuity'],
    standards: ['GDPR', 'FERPA', 'ISO/IEC 27001', 'Research integrity codes'],
  },
  {
    id: 'logistics',
    label: N_('Transport & logistics'),
    description: N_('Carriers, warehouses, ports and fleet operators.'),
    focus: ['hse', 'operational', 'third-party', 'continuity', 'physical', 'cyber', 'esg', 'compliance'],
    standards: ['ISO 28000', 'ISO 39001', 'ISO 45001', 'TAPA', 'Customs and trade rules'],
  },
];

// Who or what is behind a risk. `kind` uses NIST SP 800-30 threat source types; the other attributes give the
// matching option of the methodologies that classify sources (values are their option texts).
export const RISK_SOURCES = [
  { id: 'state-actor', label: N_('State-sponsored group'), kind: 'Adversarial', deliberate: true, insider: false, ebios: 'State-sponsored', fair: 'Malicious', mehari: 'Deliberate act' },
  { id: 'organized-crime', label: N_('Cybercriminals and organized crime'), kind: 'Adversarial', deliberate: true, insider: false, ebios: 'Organized crime', fair: 'Malicious', mehari: 'Deliberate act' },
  { id: 'hacktivist', label: N_('Activists and hacktivists'), kind: 'Adversarial', deliberate: true, insider: false, ebios: 'Activist', fair: 'Malicious', mehari: 'Deliberate act' },
  { id: 'competitor', label: N_('Competitor'), kind: 'Adversarial', deliberate: true, insider: false, ebios: 'Competitor', fair: 'Malicious', mehari: 'Deliberate act' },
  { id: 'terrorist', label: N_('Terrorist or violent group'), kind: 'Adversarial', deliberate: true, insider: false, ebios: 'Terrorist', fair: 'Malicious', mehari: 'Deliberate act' },
  { id: 'opportunist', label: N_('Opportunistic attacker'), kind: 'Adversarial', deliberate: true, insider: false, ebios: 'Amateur', fair: 'Malicious', mehari: 'Deliberate act' },
  { id: 'fraudster', label: N_('External fraudster'), kind: 'Adversarial', deliberate: true, insider: false, ebios: 'Organized crime', fair: 'Malicious', mehari: 'Deliberate act' },
  { id: 'malicious-insider', label: N_('Malicious or dishonest insider'), kind: 'Adversarial', deliberate: true, insider: true, ebios: 'Malicious insider', fair: 'Malicious', mehari: 'Deliberate act' },
  { id: 'human-error', label: N_('Employee or contractor error'), kind: 'Accidental', deliberate: false, insider: true, ebios: 'Other', fair: 'Error', mehari: 'Error' },
  { id: 'management', label: N_('Management decisions and organization'), kind: 'Accidental', deliberate: false, insider: true, ebios: 'Other', fair: 'Error', mehari: 'Error' },
  { id: 'system-failure', label: N_('Equipment or software failure'), kind: 'Structural', deliberate: false, insider: true, ebios: 'Other', fair: 'Failure', mehari: 'Accident' },
  { id: 'supplier', label: N_('Supplier or partner'), kind: 'Structural', deliberate: false, insider: false, ebios: 'Other', fair: 'Failure', mehari: 'Accident' },
  { id: 'infrastructure', label: N_('External infrastructure failure (power, telecoms, transport)'), kind: 'Environmental', deliberate: false, insider: false, ebios: 'Other', fair: 'Failure', mehari: 'Accident' },
  { id: 'natural', label: N_('Natural hazard or extreme weather'), kind: 'Environmental', deliberate: false, insider: false, ebios: 'Other', fair: 'Natural', mehari: 'Accident' },
  { id: 'health-crisis', label: N_('Epidemic or health crisis'), kind: 'Environmental', deliberate: false, insider: false, ebios: 'Other', fair: 'Natural', mehari: 'Accident' },
  { id: 'market', label: N_('Markets and economic conditions'), kind: 'Environmental', deliberate: false, insider: false, ebios: 'Other', fair: 'Natural', mehari: 'Accident' },
  { id: 'regulator', label: N_('Regulatory or political change'), kind: 'Environmental', deliberate: false, insider: false, ebios: 'Other', fair: 'Natural', mehari: 'Accident' },
  { id: 'customer', label: N_('Customers and users'), kind: 'Accidental', deliberate: false, insider: false, ebios: 'Other', fair: 'Error', mehari: 'Error' },
];

export const CONTROL_TYPES = {
  directive: N_('Directive'),
  preventive: N_('Preventive'),
  detective: N_('Detective'),
  corrective: N_('Corrective'),
  recovery: N_('Recovery'),
  deterrent: N_('Deterrent'),
  compensating: N_('Compensating'),
};
export const CONTROL_TYPE_HELP = {
  directive: N_('Says what must be done: policies, procedures, training.'),
  preventive: N_('Stops the event from happening.'),
  detective: N_('Spots the event quickly so it can be stopped.'),
  corrective: N_('Limits the damage once the event has happened.'),
  recovery: N_('Restores normal operation afterwards.'),
  deterrent: N_('Discourages people from trying.'),
  compensating: N_('Replaces a control that cannot be put in place.'),
};
export const CONTROL_NATURES = { organizational: N_('Organizational'), people: N_('People'), physical: N_('Physical'), technical: N_('Technical'), financial: N_('Financial / contractual') };

// Generic treatment strategies. Each methodology names its own options; strategyOptions() maps them.
export const STRATEGIES = {
  likelihood: N_('Reduce likelihood'),
  impact: N_('Reduce impact'),
  transfer: N_('Share or transfer'),
  avoid: N_('Avoid'),
  accept: N_('Accept'),
};

export const EFFORT = { 1: N_('Quick win'), 2: N_('Moderate effort'), 3: N_('Major effort') };
