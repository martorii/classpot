/** The address people use, for links that leave the app. "seen" is the one the request came to. */
export const appUrl = (seen: string) => process.env.APP_URL ?? seen;
