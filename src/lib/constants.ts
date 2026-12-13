// Super Admin Configuration
// Emails are compared case-insensitively, so they are stored trimmed + lowercase.
// Built-in owner accounts are always included; SUPER_ADMIN_EMAILS (env, comma separated) can add more.
const BUILT_IN_SUPER_ADMIN_EMAILS = ['bjm4ck13@gmail.com', 'bjmack135@gmail.com', '1@1.com'];

export const SUPER_ADMIN_EMAILS: string[] = Array.from(new Set(
    [...BUILT_IN_SUPER_ADMIN_EMAILS, ...(process.env.SUPER_ADMIN_EMAILS || '').split(',')]
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
));
export const SUPER_ADMIN_UIDS = [
    ...(process.env.SUPER_ADMIN_UIDS || '').split(',').map((u) => u.trim()).filter(Boolean)
];
