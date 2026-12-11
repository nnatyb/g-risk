// Methodology selection guide: a short questionnaire scored against each methodology's `fit` profile,
// plus suggested hybrids when no single methodology covers the answers well.

import { makeT, N_ } from './i18n.js';

const EN = makeT('en');

// Texts are English; translate where shown (localizeQuestions, recommend).
export const QUESTIONS = [
  {
    id: 'domain',
    weight: 3,
    label: N_('What kind of risk will you manage mostly?'),
    options: [
      { id: 'enterprise', label: N_('Enterprise / strategic risk') },
      { id: 'cyber', label: N_('Information security / cyber risk') },
      { id: 'engineering', label: N_('Product, design or process failures') },
      { id: 'safety', label: N_('Safety, health & environment hazards') },
      { id: 'project', label: N_('Project or programme risk') },
      { id: 'general', label: N_('A bit of everything') },
    ],
  },
  {
    id: 'quant',
    weight: 2,
    label: N_('Do you need results in money (e.g. expected annual loss)?'),
    options: [
      { id: 'yes', label: N_('Yes, we must express risk financially') },
      { id: 'unsure', label: N_('Nice to have') },
      { id: 'no', label: N_('No, qualitative ratings are enough') },
    ],
  },
  {
    id: 'alignment',
    weight: 2,
    label: N_('Which framework do you need to align with?'),
    options: [
      { id: 'iso31000', label: N_('ISO 31000') },
      { id: 'iso27001', label: N_('ISO/IEC 27001 (ISMS)') },
      { id: 'nist', label: N_('NIST (RMF / CSF / SP 800-30)') },
      { id: 'coso', label: N_('COSO ERM / board reporting') },
      { id: 'iec60812', label: N_('IEC 60812 / AIAG-VDA (FMEA)') },
      { id: 'anssi', label: N_('ANSSI (France) / NIS 2') },
      { id: 'clusif', label: N_('CLUSIF') },
      { id: 'none', label: N_('None in particular') },
    ],
  },
  {
    id: 'data',
    weight: 1,
    label: N_('How much data or calibrated expert estimation is available?'),
    options: [
      { id: 'low', label: N_('Little: mostly judgement') },
      { id: 'medium', label: N_('Some incident and control data') },
      { id: 'high', label: N_('Rich loss data or trained estimators') },
    ],
  },
  {
    id: 'size',
    weight: 1,
    label: N_('How large is the organization or scope?'),
    options: [
      { id: 'small', label: N_('Small team or single project') },
      { id: 'medium', label: N_('Mid-sized organization') },
      { id: 'large', label: N_('Large or regulated enterprise') },
    ],
  },
  {
    id: 'effort',
    weight: 1,
    label: N_('How much effort can each assessment take?'),
    options: [
      { id: 'light', label: N_('Light: minutes per risk') },
      { id: 'thorough', label: N_('Thorough: workshops and analysis') },
    ],
  },
];

// A translated copy of the questionnaire (question and option labels), for display.
export function localizeQuestions(t = EN) {
  return QUESTIONS.map((q) => ({
    ...q,
    label: t(q.label),
    ...(q.help ? { help: t(q.help) } : {}),
    options: q.options.map((o) => ({ ...o, label: t(o.label) })),
  }));
}

// Combinations worth composing for particular answer patterns.
const HYBRIDS = [
  {
    when: (a) => a.domain === 'cyber' && a.quant !== 'no',
    title: N_('ISO/IEC 27005 identification + FAIR quantification'),
    description:
      N_('Describe risks the ISO 27005 way (asset, threat, vulnerability, existing controls) for certification evidence, and quantify them in money with FAIR for prioritization and budget decisions.'),
    spec: {
      name: N_('ISO 27005 + FAIR hybrid'),
      picks: {
        process: 'iso-27005',
        fields: ['description', 'asset', 'threat', 'vulnerability', 'existing_controls'].map((id) => ({ from: 'iso-27005', id })),
        factors: ['tef', 'vulnerability', 'primary_loss', 'secondary_probability', 'secondary_loss'].map((id) => ({ from: 'fair', id })),
        scoring: 'fair',
        levels: 'fair',
        treatment: 'iso-27005',
        monitoring: 'iso-27005',
      },
    },
  },
  {
    when: (a) => a.domain === 'cyber' && a.alignment === 'anssi' && a.quant !== 'no',
    title: N_('EBIOS RM scenarios + FAIR quantification'),
    description:
      N_('Build attacker-centric strategic and operational scenarios with EBIOS RM, then put a financial figure on the most important ones with FAIR.'),
    spec: {
      name: N_('EBIOS RM + FAIR hybrid'),
      picks: {
        process: 'ebios-rm',
        fields: ['description', 'business_value', 'feared_event', 'risk_origin', 'target_objective', 'ecosystem_path', 'operational_scenario'].map((id) => ({ from: 'ebios-rm', id })),
        factors: ['tef', 'vulnerability', 'primary_loss', 'secondary_probability', 'secondary_loss'].map((id) => ({ from: 'fair', id })),
        scoring: 'fair',
        levels: 'fair',
        treatment: 'ebios-rm',
        monitoring: 'ebios-rm',
      },
    },
  },
  {
    when: (a) => a.domain === 'cyber' && (a.alignment === 'iso27001' || a.alignment === 'clusif') && a.effort === 'thorough',
    title: N_('ISO/IEC 27005 process + MEHARI scenarios and seriousness grid'),
    description:
      N_('Run the ISO 27005 process for ISMS evidence while using MEHARI’s scenario fields, potentiality/impact scales and security-service levels.'),
    spec: {
      name: N_('ISO 27005 + MEHARI hybrid'),
      picks: {
        process: 'iso-27005',
        fields: [
          ...['description', 'asset', 'threat', 'control_reference'].map((id) => ({ from: 'iso-27005', id })),
          ...['scenario_ref', 'criterion', 'event_type', 'security_services'].map((id) => ({ from: 'mehari', id })),
        ],
        factors: ['potentiality', 'impact', 'dissuasion', 'prevention', 'confinement', 'palliation'].map((id) => ({ from: 'mehari', id })),
        scoring: 'mehari',
        levels: 'mehari',
        treatment: 'iso-27005',
        monitoring: 'iso-27005',
      },
    },
  },
  {
    when: (a) => a.domain === 'enterprise' && a.quant === 'yes',
    title: N_('COSO ERM structure + FAIR quantification'),
    description:
      N_('Keep COSO’s objective-linked risk descriptions and portfolio process for the board, but express exposure as annualized loss with FAIR.'),
    spec: {
      name: N_('COSO + FAIR hybrid'),
      picks: {
        process: 'coso-erm',
        fields: ['objective', 'category', 'description', 'drivers'].map((id) => ({ from: 'coso-erm', id })),
        factors: ['tef', 'vulnerability', 'primary_loss', 'secondary_probability', 'secondary_loss'].map((id) => ({ from: 'fair', id })),
        scoring: 'fair',
        levels: 'fair',
        treatment: 'coso-erm',
        monitoring: 'coso-erm',
      },
    },
  },
  {
    when: (a) => (a.domain === 'engineering' || a.domain === 'safety') && a.alignment === 'iso31000',
    title: N_('ISO 31000 framework + FMEA analysis'),
    description:
      N_('Run the ISO 31000 process and treatment options, while analysing failure modes with FMEA’s Severity × Occurrence × Detection rating.'),
    spec: {
      name: N_('ISO 31000 + FMEA hybrid'),
      picks: {
        process: 'iso-31000',
        fields: ['item', 'function', 'failure_mode', 'effect', 'cause', 'prevention_controls', 'detection_controls'].map((id) => ({ from: 'fmea', id })),
        factors: ['severity', 'occurrence', 'detection'].map((id) => ({ from: 'fmea', id })),
        scoring: 'fmea',
        levels: 'fmea',
        treatment: 'iso-31000',
        monitoring: 'iso-31000',
      },
    },
  },
  {
    when: (a) => a.domain === 'safety' && a.effort === 'thorough',
    title: N_('Bow-tie barriers + FMEA rating'),
    description: N_('Map causes, barriers and consequences with a bow-tie, then rate each threat line with FMEA’s three factors so detection weaknesses surface.'),
    spec: {
      name: N_('Bow-tie + FMEA hybrid'),
      picks: {
        process: 'bowtie',
        fields: ['hazard', 'top_event', 'threats', 'consequences', 'preventive_barriers', 'recovery_barriers', 'escalation_factors'].map((id) => ({ from: 'bowtie', id })),
        factors: ['severity', 'occurrence', 'detection'].map((id) => ({ from: 'fmea', id })),
        scoring: 'fmea',
        levels: 'fmea',
        treatment: 'bowtie',
        monitoring: 'bowtie',
      },
    },
  },
  {
    when: (a) => a.size === 'small' && a.domain === 'cyber' && a.quant === 'no',
    title: N_('OCTAVE Allegro identification + lightweight 3×3 rating'),
    description: N_('Use Allegro’s asset-centric threat scenarios but rate them on a quick 3×3 grid when workshop time is scarce.'),
    spec: {
      name: N_('Allegro + 3×3 hybrid'),
      picks: {
        process: 'octave-allegro',
        fields: ['asset', 'container', 'actor', 'means', 'motive', 'outcome', 'consequences'].map((id) => ({ from: 'octave-allegro', id })),
        factors: ['likelihood', 'impact'].map((id) => ({ from: 'lightweight-3x3', id })),
        scoring: 'lightweight-3x3',
        levels: 'lightweight-3x3',
        treatment: 'octave-allegro',
        monitoring: 'lightweight-3x3',
      },
    },
  },
];

export function recommend(answers, library, t = EN) {
  const answered = QUESTIONS.filter((q) => answers[q.id]);
  const maxScore = answered.reduce((s, q) => s + 3 * q.weight, 0) || 1;
  const ranked = library
    .filter((m) => m.fit)
    .map((m) => {
      let score = 0;
      const reasons = [];
      const concerns = [];
      for (const q of answered) {
        const v = m.fit[q.id]?.[answers[q.id]] ?? 1;
        score += v * q.weight;
        const label = q.options.find((o) => o.id === answers[q.id])?.label;
        const opt = label === undefined ? label : t(label);
        if (v >= 3) reasons.push(opt);
        if (v === 0) concerns.push(opt);
      }
      return { id: m.id, name: m.name, summary: m.summary, score, pct: Math.round((100 * score) / maxScore), reasons, concerns };
    })
    .sort((a, b) => b.score - a.score);
  const hybrids = HYBRIDS.filter((h) => h.when(answers)).map(({ title, description, spec }) => ({
    title: t(title),
    description: t(description),
    spec: { ...spec, name: t(spec.name) },
  }));
  return { ranked, hybrids };
}
