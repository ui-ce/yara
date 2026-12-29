import { Injectable, signal } from '@angular/core';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase-client';
import type { AppUser } from '../models/user.model';
import { evaluatePassword, passwordsMatch, sanitizeInput, validateEmail, validateFullName } from '../utils/validators';

export interface AuthResult {
success: boolean;
error: string | null;
requiresEmailConfirmation?: boolean;
}

// Password hashing, session/JWT issuance, and account storage live in
// Supabase Auth; admin authorization is verified exclusively from
// server-controlled sources (JWT app_metadata.is_admin or public.admin_users
// via public.is_admin() — see docs/database/01_core_auth_admin.sql).
@Injectable({ providedIn: 'root' })
export class AuthService {
public readonly currentUser = signal<AppUser | null>(null);
public readonly isInitializing = signal(true);
public readonly isSubmitting = signal(false);

private sessionSeq = 0;

public constructor() {
const fallbackTimer = setTimeout(() => {
this.isInitializing.set(false);
}, 3500);

const finishIfLatest = (seq: number) => {
if (seq === this.sessionSeq) {
clearTimeout(fallbackTimer);
this.isInitializing.set(false);
}
};

supabase.auth
.getSession()
.then(async ({ data }) => {
const seq = await this.applySession(data.session);
finishIfLatest(seq);
})
.catch(() => {
this.currentUser.set(null);
clearTimeout(fallbackTimer);
this.isInitializing.set(false);
});

supabase.auth.onAuthStateChange((_event, session) => {
void this.applySession(session).then((seq) => {
finishIfLatest(seq);
});
});
}

public async register(
fullNameRaw: string,
emailRaw: string,
password: string,
confirmPassword: string,
): Promise<AuthResult> {
const fullName = sanitizeInput(fullNameRaw);
const email = sanitizeInput(emailRaw).toLowerCase();

const nameCheck = validateFullName(fullName);
if (!nameCheck.valid) {
return { success: false, error: nameCheck.message };
}
const emailCheck = validateEmail(email);
if (!emailCheck.valid) {
return { success: false, error: emailCheck.message };
}
if (!evaluatePassword(password).valid) {
return { success: false, error: 'Password does not meet the requirements below.' };
}
if (!passwordsMatch(password, confirmPassword)) {
return { success: false, error: 'Passwords do not match.' };
}

this.isSubmitting.set(true);
try {
const { data, error } = await supabase.auth.signUp({
email,
password,
options: { data: { full_name: fullName } },
});

if (error) {
return { success: false, error: this.mapAuthError(error.message) };
}

if (data.session) {
await this.applySession(data.session);
return { success: true, error: null, requiresEmailConfirmation: false };
}
return { success: true, error: null, requiresEmailConfirmation: true };
} finally {
this.isSubmitting.set(false);
}
}

public async login(emailRaw: string, password: string): Promise<AuthResult> {
const email = sanitizeInput(emailRaw).toLowerCase();

const emailCheck = validateEmail(email);
if (!emailCheck.valid) {
return { success: false, error: emailCheck.message };
}
if (!password) {
return { success: false, error: 'Password is required.' };
}

this.isSubmitting.set(true);
try {
const { data, error } = await supabase.auth.signInWithPassword({ email, password });

if (error) {
return { success: false, error: this.mapAuthError(error.message) };
}

await this.applySession(data.session);
return { success: true, error: null };
} finally {
this.isSubmitting.set(false);
}
}

public async logout(): Promise<void> {
this.sessionSeq += 1;
await supabase.auth.signOut();
this.currentUser.set(null);
}

private async applySession(session: Session | null): Promise<number> {
const seq = ++this.sessionSeq;
const user = session?.user;
if (!user) {
this.currentUser.set(null);
return seq;
}

const isAdmin = await this.resolveAdminStatus(user);
if (seq !== this.sessionSeq) {
return seq;
}

this.currentUser.set({
id: user.id,
email: user.email ?? '',
fullName: typeof user.user_metadata?.['full_name'] === 'string' ? user.user_metadata['full_name'] : '',
isAdmin,
});
return seq;
}

private async resolveAdminStatus(user: Session['user']): Promise<boolean> {
if (user.app_metadata?.['is_admin'] === true) {
return true;
}
try {
const rpcPromise = supabase.rpc('is_admin');
const timeoutPromise = new Promise<{ data: null; error: Error }>((resolve) =>
setTimeout(() => resolve({ data: null, error: new Error('timeout') }), 2500),
);
const { data, error } = await Promise.race([rpcPromise, timeoutPromise]);
return !error && data === true;
} catch {
return false;
}
}

private mapAuthError(message: string): string {
const lower = message.toLowerCase();

if (lower.includes('already registered') || lower.includes('already exists')) {
return 'This email is already registered.';
}
if (lower.includes('invalid login credentials')) {
return 'Incorrect email or password.';
}
if (lower.includes('email not confirmed')) {
return 'Please confirm your email before signing in.';
}
if (lower.includes('password should be at least') || lower.includes('password')) {
return 'Password does not meet the minimum requirements.';
}
if (lower.includes('rate limit') || lower.includes('too many')) {
return 'Too many attempts. Please wait a moment and try again.';
}
return 'Something went wrong. Please try again.';
}
}
