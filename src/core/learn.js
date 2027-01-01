// The lessons of the Learn page: short, one screen each. Used by the page, the quick search and the server, which
// keeps what each person has done.
//
// [[Name]] in a text is a button, tab or field, by its English name: the page shows it in the reader's language,
// so a lesson always uses the words that are on the screen. test/learn.test.js checks that each one exists.
//
// open: the screen the lesson is about. See placeOf() below.
// roles: who can do it (everyone reads every lesson).
import { N_ } from './i18n.js';

export const LESSON_GROUPS = [
  { id: 'start', label: N_('First steps') },
  { id: 'risks', label: N_('Work on risks') },
  { id: 'checks', label: N_('Controls and vulnerabilities') },
  { id: 'suppliers', label: N_('Work with suppliers') },
  { id: 'follow', label: N_('Follow and report') },
  { id: 'admin', label: N_('For administrators') },
];

export const LESSONS = [
  {
    id: 'tour', group: 'start', minutes: 1, open: 'home',
    title: N_('Find your way around'),
    about: N_('CYPHER-Risk keeps everything in registers: lists of assets, lists of risks and one directory of suppliers. The menu on the left opens them.'),
    steps: [
      N_('Start from [[Home]]: it shows what needs attention in the registers shared with you.'),
      N_('Open [[Risk registers]], then a register. Its tabs hold the risks, the compliance, the versions and the reports.'),
      N_('Press Ctrl+K, or select [[Search…]], and type a few letters to go to any risk, asset, supplier or page.'),
      N_('Switch between English and French with EN and FR at the top. Your choice follows you.'),
    ],
    tip: N_('Nothing to look at yet? A new installation offers invented companies on the home page. Create one, try everything, then delete it.'),
    alt: N_('The home page, with the menu on the left, the quick search and the language switch at the top.'),
  },
  {
    id: 'roles', group: 'start', minutes: 2, open: 'register:people', roles: 'owner',
    title: N_('Roles and sharing'),
    about: N_('People see only the registers shared with them. The role you give decides what they can do there.'),
    steps: [
      N_('Open a register, then its [[People]] tab.'),
      N_('Choose a [[Person or group]].'),
      N_('Choose the [[Role]]. A viewer reads and comments, an approver decides on accepted risks and checks finished actions, a contributor adds risks, an editor changes everything, an owner also shares.'),
      N_('Select [[Share]]. The person is told at once.'),
    ],
    tip: N_('Each account also has a role for the whole application. Administrators and risk managers can create registers; auditors read all of them. An administrator sets it in [[People & groups]].'),
    alt: N_('The People tab of a register: who has access, and the form to share it.'),
  },
  {
    id: 'assets', group: 'start', minutes: 2, open: 'assets', roles: 'manager',
    title: N_('List your assets'),
    about: N_('Assets are what you protect: data, services, software, premises. Their value helps to rate the risks.'),
    steps: [
      N_('Open [[Asset registers]] and select [[+ New asset register]]. Start empty, from a file, from a platform or from an example.'),
      N_('In the register, select [[+ Add asset]]. Give it a name, a type, an owner and its value.'),
      N_('Under [[Relies on]], tick the assets it needs. They inherit its value.'),
      N_('To add many at once, use [[Import…]] with an Excel or CSV file. A template is there to download.'),
      N_('Select some assets, then [[Assess risks…]] to create a draft risk for each threat.'),
    ],
    tip: N_('Start with the ten assets you could not work without. You can add the others later.'),
    alt: N_('An asset register, with the value of each asset and the buttons to add or import.'),
  },
  {
    id: 'register', group: 'start', minutes: 2, open: 'registers', roles: 'manager',
    title: N_('Create your risk register'),
    about: N_('A register holds the risks of one subject, such as a service, a project or the whole company, assessed with one methodology.'),
    steps: [
      N_('Not sure which methodology to use? Answer the questions of the [[Selection guide]].'),
      N_('Open [[Risk registers]] and select [[+ New register]].'),
      N_('Give it a name and choose its [[Methodology]].'),
      N_('Choose the asset register it works on and your sector. Both are optional and improve the suggestions.'),
      N_('Select [[Create register]].'),
    ],
    tip: N_('Choose the methodology with care: it decides how risks are rated in this register. The built-in ones follow published standards.'),
    alt: N_('The form to create a risk register, with its name and its methodology.'),
  },
  {
    id: 'identify', group: 'risks', minutes: 2, open: 'register:risks', roles: 'contributor',
    title: N_('Identify risks'),
    about: N_('Go through what could go wrong, one category at a time. The library offers ready-made scenarios to choose from.'),
    steps: [
      N_('Open a register and select [[✦ Identify risks]].'),
      N_('Choose a category on the left and read its questions. The categories that matter in your sector are marked.'),
      N_('Tick the scenarios that apply to you, or type your own risk and press Enter.'),
      N_('Select [[Create the selected risks]]. They appear in the [[Risks]] tab, ready to be assessed.'),
    ],
    tip: N_('For a single risk, [[+ Add risk]] is quicker.'),
    alt: N_('The window to identify risks: categories on the left, scenarios to tick on the right.'),
  },
  {
    id: 'assess', group: 'risks', minutes: 2, open: 'risk', roles: 'contributor',
    title: N_('Assess a risk'),
    about: N_('Rate how likely a risk is and how bad it would be. CYPHER-Risk works out the level with the rules of your methodology.'),
    steps: [
      N_('Open a risk. Check its description and choose a [[Risk owner]].'),
      N_('Under [[Affected assets]], select [[Choose…]]. [[Fill from assets]] then proposes the impact from their value.'),
      N_('Under [[Inherent risk]], rate the risk as it is today. The level appears at once.'),
      N_('Select [[How is it calculated?]] to see the steps behind the level.'),
      N_('Select [[Save]].'),
    ],
    tip: N_('[[Build the analysis map]] guides you from the assets to the consequences and proposes the ratings. To rate as a group, use the [[Workshop]] tab: votes stay hidden until everyone has voted.'),
    alt: N_('The Inherent risk part of a risk: the ratings, and the level they give.'),
  },
  {
    id: 'treat', group: 'risks', minutes: 2, open: 'risk', roles: 'contributor',
    title: N_('Plan the treatment and its cost'),
    about: N_('Decide what to do about a risk: reduce it, avoid it, share it or accept it. Then list the actions, with an owner, a date and a cost.'),
    steps: [
      N_('In a risk, choose the [[Decision]] under [[Treatment]].'),
      N_('Under [[Proposed controls]], select [[Add]] for those you want, or write your own with [[+ Own action]].'),
      N_('Give each action an owner and a due date. Its cost and its evidence are under [[Details…]].'),
      N_('Select [[Estimate from the actions]] to fill in the [[Residual risk]], the level expected once the actions are done. Correct it if needed.'),
      N_('Select [[Save]].'),
    ],
    tip: N_('To accept a risk above your risk appetite, give a reason and an end date. Someone else has to approve it.'),
    alt: N_('The Treatment part of a risk: the decision, the actions with their owner and date, and the proposed controls.'),
  },
  {
    id: 'simulate', group: 'risks', minutes: 1, open: 'register:simulation',
    title: N_('Compare plans and budgets'),
    about: N_('See what your actions would change before you pay for them. The simulation changes nothing in the register.'),
    steps: [
      N_('Open a register, then its [[Simulation]] tab.'),
      N_('Compare [[Today (done only)]] with [[Everything planned]].'),
      N_('Untick an action to see the risks it was holding down.'),
      N_('Enter a [[Budget]] and select [[Best choice for this budget]].'),
    ],
    tip: N_('The simulation needs the cost of the actions. Enter it in each risk, under [[Details…]].'),
    alt: N_('The Simulation tab: the cost of the chosen actions and the level of each risk without and with them.'),
  },
  {
    id: 'compliance', group: 'checks', minutes: 2, open: 'register:compliance', roles: 'editor',
    title: N_('Controls and compliance'),
    about: N_('Follow a framework such as ISO/IEC 27001 Annex A. The state of each item comes from your treatment actions, so nothing is entered twice.'),
    steps: [
      N_('Open a register, then its [[Compliance]] tab.'),
      N_('Select [[Frameworks…]] and tick those you follow.'),
      N_('Open an item to see the controls that answer it and the risks it treats.'),
      N_('Say whether it applies, and why. Record the result of a test with [[Test and evidence…]].'),
      N_('Select [[Statement of Applicability (Excel)]] to download the document auditors ask for.'),
    ],
    tip: N_('Tick several items, then use [[Answer for the selected items…]] to answer them together.'),
    alt: N_('The Compliance tab: the framework followed, its progress and the state of each item.'),
  },
  {
    id: 'vulnerabilities', group: 'checks', minutes: 2, open: 'vulnerabilities',
    title: N_('Known vulnerabilities'),
    about: N_('Tell CYPHER-Risk which products your assets use. It finds their known vulnerabilities in a database kept on your own server.'),
    steps: [
      N_('Edit an asset. Under [[Technology]], choose its platform and enter its version.'),
      N_('A risk manager or an administrator downloads a public list, such as the CISA one, and loads it with [[Import a feed…]] in the [[Vulnerability database]] tab of the risk library.'),
      N_('Open a risk tied to the asset. Its vulnerabilities are under [[Weaknesses and vulnerabilities]].'),
      N_('Say what you decided for each one: [[Applies]], [[Treat]], [[Not applicable]] or [[Fixed]].'),
    ],
    tip: N_('Import a new list every week. The owners of the risks concerned are told about what is new.'),
    alt: N_('The Vulnerability database tab, with the button to import a public list.'),
  },
  {
    id: 'supplier', group: 'suppliers', minutes: 2, open: 'suppliers',
    title: N_('Approve a new supplier'),
    about: N_('Check a supplier before you depend on it: a request, a questionnaire, then a decision with an end date.'),
    steps: [
      N_('Open [[Suppliers]] and select [[Ask for a supplier…]]. Say what you need and which data they would see.'),
      N_('In the page of the supplier, select [[Prepare it…]]. The length of the questionnaire follows how much you depend on them.'),
      N_('Send the file to the supplier. They fill it in without an account. Load what they return with [[Load the answers…]].'),
      N_('Read the answers and select [[Complete the review…]]. Weak answers become findings to fix.'),
      N_('Select [[Decide…]] to approve, approve with conditions or refuse.'),
    ],
    tip: N_('Everyone can ask for a supplier, except auditors. Risk managers, administrators and the person in charge of the supplier prepare the questionnaire and decide.'),
    alt: N_('The page of a supplier: the four steps from the request to the approval, and what needs attention.'),
  },
  {
    id: 'supplier-follow', group: 'suppliers', minutes: 2, open: 'supplier',
    title: N_('Follow a supplier, and leave it'),
    about: N_('After the approval, keep the contracts, incidents and service levels together, and be ready to leave.'),
    steps: [
      N_('Open a supplier. [[To look at]] lists what needs a decision, such as a contract to end or a late finding.'),
      N_('Keep it up to date with [[+ Add a contract]], [[+ Record an incident]] and [[+ Add a service level]].'),
      N_('Use [[Choose assets…]] to say what it runs for you. The map then shows what stops if it fails.'),
      N_('When CYPHER-Risk asks for it, select [[Assess again…]].'),
      N_('To end the relation, select [[Leave this supplier…]]. The steps are prepared with their dates.'),
    ],
    tip: N_('Practise your exit plan before you need it, and keep the result with [[Record a test…]].'),
    alt: N_('The page of a supplier to assess again: why, its approval, and what needs a decision.'),
  },
  {
    id: 'dashboard', group: 'follow', minutes: 1, open: 'home',
    title: N_('Arrange your dashboard'),
    about: N_('The home page brings all your registers together. Each person can arrange their own.'),
    steps: [
      N_('Select a bar or a cell in a chart: the other charts show the same risks only. [[Clear all]] goes back.'),
      N_('Select [[Customize]] to move, resize or remove a chart.'),
      N_('Select [[+ Add a widget]] to add one, or [[Ready-made dashboards…]] to start from a full page.'),
      N_('Select [[✓ Done]].'),
    ],
    tip: N_('Risk managers and administrators can choose [[Make it the default for everyone]].'),
    alt: N_('The dashboard while it is being arranged, with the tools of each widget.'),
  },
  {
    id: 'reminders', group: 'follow', minutes: 2, open: 'register:indicators',
    title: N_('Indicators and reminders'),
    about: N_('Indicators show a risk growing before it happens. Reminders tell each person, once a day, what is due or late.'),
    steps: [
      N_('Open a register, then its [[Indicators]] tab, and select [[+ New indicator]].'),
      N_('Set the two limits, [[To watch from]] and [[Alert from]], and a [[Person in charge]].'),
      N_('Add a figure from time to time with [[Enter a value]]. The person in charge is told when a limit is crossed.'),
      N_('Reminders appear under the bell at the top. Turn on emails in [[My account & security]].'),
    ],
    tip: N_('An administrator sets the mail server and the number of days before a date in [[Email notifications]].'),
    alt: N_('The Indicators tab: each figure with its limits and its latest values.'),
  },
  {
    id: 'versions', group: 'follow', minutes: 1, open: 'register:versions', roles: 'editor',
    title: N_('Keep versions'),
    about: N_('Keep a register exactly as it is on a given day, for a committee, an audit or a comparison.'),
    steps: [
      N_('Open a register, then its [[Versions]] tab.'),
      N_('Select [[Keep a version now]] and give it a name.'),
      N_('Under [[What changed]], choose two dates and select [[Compare]].'),
      N_('Select [[Report]] next to a version to get the report of that day.'),
    ],
    tip: N_('Next to [[Keep a version:]], choose every month or every quarter to have it done for you.'),
    alt: N_('The Versions tab: the versions kept, and what changed since one of them.'),
  },
  {
    id: 'reports', group: 'follow', minutes: 1, open: 'register:report',
    title: N_('Reports and exports'),
    about: N_('Turn a register into a document for your management, or into data for another tool.'),
    steps: [
      N_('Open a register, then its [[Reports & export]] tab.'),
      N_('Write an [[Executive summary]] and select [[Save summary]].'),
      N_('Choose the [[Report language]].'),
      N_('Select [[Open report (print or save as PDF)]] or [[Download for Word (.docx)]].'),
      N_('For the figures, use [[Excel workbook (.xlsx)]] or [[Spreadsheet (CSV)]].'),
    ],
    tip: N_('An administrator adds your logo, your colors and a marking such as “Confidential” in [[Branding]].'),
    alt: N_('The Reports & export tab: the report, its language, the summary and the data files.'),
  },
  {
    id: 'backup', group: 'admin', minutes: 1, open: 'admin:system', roles: 'admin',
    title: N_('Back up and restore'),
    about: N_('Everything is on your own server, so its copies are up to you. CYPHER-Risk makes one every day.'),
    steps: [
      N_('Open [[System & requirements]].'),
      N_('Look at [[How CYPHER-Risk is doing]]: the last copy, free space and the certificate. You also get a message when one of them needs you.'),
      N_('Under [[Daily copies]], see where the copies are.'),
      N_('Copy that folder to another computer or disk as well.'),
      N_('To move to another computer, select [[Download backup]], then [[Restore from file]] on the new one.'),
    ],
    tip: N_('The downloaded file holds no passwords or keys. The daily copies do: keep them in a safe place.'),
    alt: N_('The Backup & restore part of the System & requirements page.'),
  },
];

export const ROLE_NEEDED = {
  contributor: N_('Needs the Contributor role in the register, or a higher one.'),
  editor: N_('Needs the Editor role in the register, or a higher one.'),
  owner: N_('Needs the Owner role in the register.'),
  manager: N_('For risk managers and administrators.'),
  admin: N_('For administrators.'),
};

export const lessonById = (id) => LESSONS.find((l) => l.id === id) ?? null;

/** The lessons a person has done, without what is not a lesson (any more). */
export const cleanDone = (list) => LESSONS.map((l) => l.id).filter((id) => Array.isArray(list) && list.includes(id));

/** A text cut at its [[names]]: [{ text }, { name }, …]. */
export function textParts(s) {
  return s.split(/(\[\[.+?\]\])/).filter(Boolean).map((x) => (x.startsWith('[[') ? { name: x.slice(2, -2) } : { text: x }));
}

/**
 * The address of the screen of a lesson, with the person's own registers when they have some.
 * have: { register, risk, supplier, admin } → identifiers, or nothing.
 */
export function placeOf(open, have = {}) {
  const [what, tab] = open.split(':');
  if (what === 'register') return have.register ? `#/registers/${have.register}?view=${tab}` : '#/registers';
  if (what === 'risk') return have.risk ? `#/registers/${have.register}/risks/${have.risk}` : have.register ? `#/registers/${have.register}?view=risks` : '#/registers';
  if (what === 'supplier') return have.supplier ? `#/suppliers/${have.supplier}` : '#/suppliers';
  if (what === 'admin') return have.admin ? `#/admin/${tab}` : null;
  return { home: '#/', registers: '#/registers', assets: '#/assets', suppliers: '#/suppliers', vulnerabilities: '#/library?view=vulns' }[what];
}
