/**
 * CRM light / dark theme. Separate from the public website's theme (next-themes).
 * The choice is kept per browser and applied as <html data-crm-theme="dark">, so
 * pop-ups rendered outside .crm-root are themed too. Colours are in globals.css.
 */

export type CrmTheme = "light" | "dark";

export const CRM_THEME_KEY = "bhookr_crm_theme";
export const CRM_THEME_ATTR = "data-crm-theme";

/** Runs before first paint so a dark CRM never flashes white on load. */
export const CRM_THEME_SCRIPT = `try{if(localStorage.getItem("${CRM_THEME_KEY}")==="dark")document.documentElement.setAttribute("${CRM_THEME_ATTR}","dark")}catch(e){}`;
