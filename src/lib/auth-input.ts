export type LoginState = {
  error?: string;
  fields?: { email?: string; password?: string };
};

export function parseLogin(form: FormData) {
  const value = form.get("email");
  const password = form.get("password");
  const email = typeof value === "string" ? value.trim() : "";
  const fields: NonNullable<LoginState["fields"]> = {};
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fields.email = "Enter a valid email address.";
  if (typeof password !== "string" || !password.length || password.length > 1024) {
    return {
      fields: { ...fields, password: "Enter your password (up to 1024 characters)." },
    };
  }
  if (fields.email) return { fields };
  return { credentials: { email, password } };
}
