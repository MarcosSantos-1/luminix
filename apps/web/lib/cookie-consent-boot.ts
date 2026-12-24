/** Shared with the server: the cookie notice comes in the HTML, so it paints with the page. */
export const COOKIE_KEY = 'luminix:cookie-consent'
export const COOKIE_MAX_AGE = 365 * 86_400_000

/**
 * Runs before the first paint: marks the page of who already chose, so the server-rendered
 * notice never flashes for them. Same rule as read() in cookie-consent.ts.
 */
export const cookieChoiceScript = `try{var s=JSON.parse(localStorage.getItem('${COOKIE_KEY}'));if(s&&s.at&&Date.now()-s.at<=${COOKIE_MAX_AGE}&&(s.choice==='all'||s.choice==='essential'))document.documentElement.setAttribute('data-cookie-choice','')}catch(e){}`
