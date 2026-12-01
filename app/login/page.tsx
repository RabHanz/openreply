import { EMAIL_PROVIDER_ID, signIn } from "@/lib/auth";
import { getCampaignTemplate } from "@/lib/templates/campaign-templates";
import { DemoNotice } from "@/components/demo-notice";
import { SlipnoteMark } from "@/components/brand-mark";

export const metadata = {
  title: "Login - Slipnote",
  description: "Sign in to manage Instagram comment-to-DM campaigns.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    checkEmail?: string;
    callbackUrl?: string;
    template?: string;
    error?: string;
  }>;
}) {
  const params = await searchParams;
  const checkEmail = params.checkEmail === "1";
  const refused = params.error === "AccessDenied";
  const failed = Boolean(params.error) && !refused;
  const selectedTemplate = getCampaignTemplate(params.template);
  const templateCallbackUrl = selectedTemplate
    ? `/campaigns/new?template=${selectedTemplate.slug}`
    : null;
  const callbackUrl = params.callbackUrl ?? templateCallbackUrl ?? "/dashboard";

  async function sendMagicLink(formData: FormData) {
    "use server";
    await signIn(EMAIL_PROVIDER_ID, {
      email: String(formData.get("email") ?? ""),
      redirectTo: callbackUrl,
    });
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-md">
        <div className="mb-8">
          <SlipnoteMark className="h-10 w-10" />
          <p className="label-mono mt-6">Comment in, DM out</p>
          <h1 className="mt-2 text-5xl italic leading-none text-foreground">
            Slipnote
          </h1>
          <p className="text-muted text-sm leading-relaxed mt-3 max-w-sm">
            {selectedTemplate
              ? `Sign in to use the ${selectedTemplate.title} template.`
              : "Enter your email and we will send you a sign-in link. No password."}
          </p>
        </div>

        <DemoNotice variant="panel" />

        <div className="panel rounded-sm p-8">
          {selectedTemplate && !checkEmail && (
            <div className="mb-5 border border-accent/20 bg-accent/10 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-accent">
                Template selected
              </p>
              <p className="mt-2 text-sm font-semibold text-foreground">
                {selectedTemplate.title}
              </p>
            </div>
          )}

          {refused && (
            <div className="mb-5 rounded border border-warning/20 bg-warning/10 p-4 text-sm text-warning">
              That email is not on the list for this workspace. Ask Rabee to add it, then try
              again with the same address.
            </div>
          )}
          {failed && (
            <div className="mb-5 rounded border border-error/20 bg-error/10 p-4 text-sm text-error">
              The sign-in link could not be sent or has expired. Enter your email again for a new
              one.
            </div>
          )}

          {checkEmail ? (
            <div className="text-center py-4">
              <h2 className="text-lg font-semibold mb-2">Check your email</h2>
              <p className="text-sm text-muted">
                We sent you a secure sign-in link. Open it on this device to
                continue.
              </p>
            </div>
          ) : (
            <form action={sendMagicLink} className="space-y-5">
              <div className="space-y-2">
                <label
                  htmlFor="email"
                  className="block text-sm font-medium text-foreground"
                >
                  Your email
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@company.com"
                  className="w-full px-4 py-3 rounded bg-surface border border-border text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:outline-none transition-colors"
                />
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 rounded-sm bg-accent px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                Send me a sign-in link
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
