import { CONTACT_EMAIL, SITE_URL } from "./institutional.js";
/** Single source of truth for the server version (kept in sync with package.json). */
export const VERSION = "6.0.0";
export const USER_AGENT = `senado-br-mcp/${VERSION} (+${SITE_URL}; ${CONTACT_EMAIL})`;
