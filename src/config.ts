/**
 * Identifies this app to Google. Not a secret: it only works from the site's own address.
 * While it is empty, the app runs as a demo only.
 */
export const GOOGLE_CLIENT_ID: string =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '1035486750609-6l3ukv06qc1bk885k1lp6a2t1ife06c4.apps.googleusercontent.com';
