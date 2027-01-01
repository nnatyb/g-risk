// The application was called G-Risk up to version 0.1. Installations, files, scripts and browsers from that time
// must keep working, so the names it used are listed here, and only here for JavaScript. The install scripts and
// docker-compose.yml name the old service, settings file and volume themselves.
import { APP_ID, APP_NAME } from './app.js';

export const OLD = {
  name: 'G-Risk',
  id: 'g-risk', //            database, daily copies, settings file, browser storage, file formats
  env: 'GRISK_', //           settings
  cookie: 'grisk_', //        cookies and access tokens
  header: 'x-grisk', //       request and webhook headers
};

/** A text stored by an earlier version, with the name of today. */
export const renamed = (s) => (typeof s === 'string' ? s.replaceAll(OLD.name, APP_NAME) : s);

/** Is this the format of one of our files, under either name? sameFormat('g-risk-answers', 'cypher-risk-answers') */
export const sameFormat = (value, format) => value === format || value === format.replace(APP_ID, OLD.id);
