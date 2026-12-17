'use client';

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";
import { authHelpers, auditLog } from "@/lib/pocketbase";
import { AlertCircleIcon, CheckCircleIcon } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { toast } from "sonner";

// Google "G" brand mark (lucide ships no brand icons). Multi-color per Google
// brand guidelines so it reads as an official sign-in affordance.
function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}

function MicrosoftIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#F25022" d="M3 3h8.5v8.5H3z" />
      <path fill="#7FBA00" d="M12.5 3H21v8.5h-8.5z" />
      <path fill="#00A4EF" d="M3 12.5h8.5V21H3z" />
      <path fill="#FFB900" d="M12.5 12.5H21V21h-8.5z" />
    </svg>
  );
}

export function LoginForm({
  className,
  ...props
}: React.ComponentProps<"form">) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "otp">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpId, setOtpId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [microsoftLoading, setMicrosoftLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Resend protection
  const RESEND_COOLDOWN = 30; // seconds
  const MAX_RESENDS = 3; // per email session
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendCount, setResendCount] = useState(0);

  // Tick down the cooldown every second
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setInterval(() => {
      setResendCooldown((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [resendCooldown]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    try {
      setLoading(true);
      if (step === "email") {
        // check if the email is authorized to login
        const userCheck = await authHelpers.checkEmail(email.toLowerCase().trim());
        console.log(userCheck);
        if (!userCheck.success) {
          // Log unauthorized login attempt
          auditLog.log({
            action: 'login_attempt',
            actorType: 'user',
            actorEmail: email.toLowerCase().trim(),
            status: 'failure',
            severity: 'warning',
            message: 'Unauthorized login attempt',
          });
          setError("You are not authorized to login.");
          return;
        }

        const res = await authHelpers.requestOTP(email.toLowerCase().trim());
        if (res.success && res.otpId) {
          // Log OTP request
          auditLog.log({
            action: 'otp_request',
            actorType: 'user',
            actorEmail: email.toLowerCase().trim(),
            status: 'success',
            severity: 'info',
            message: 'OTP requested for login',
          });
          setOtpId(res.otpId);
          setStep("otp");
          setInfo("OTP sent to your email.");
          // Start cooldown after initial send
          setResendCooldown(RESEND_COOLDOWN);
          setResendCount(0);
        } else {
          // Log failed OTP request
          auditLog.log({
            action: 'otp_request',
            actorType: 'user',
            actorEmail: email.toLowerCase().trim(),
            status: 'failure',
            severity: 'error',
            message: 'OTP request failed',
          });
          setError("Email not found or OTP could not be sent.");
        }
      } else if (step === "otp" && otpId) {
        const res = await authHelpers.verifyOTP(otpId, otp.trim());
        console.log(res);
        if (res.success && res.user) {
          // Logged in
          // check if the user record has status as true
          if (res.user.status) {
            // User is active, proceed to dashboard
            // Log successful login (non-blocking)
            auditLog.log({
              action: 'login',
              actorType: 'user',
              actorId: res.user.id,
              actorName: res.user.name || res.user.fullName || res.user.username || undefined,
              actorEmail: res.user.email,
              status: 'success',
              severity: 'info',
              message: 'User logged in successfully via OTP',
            });
            router.push("/dashboard");
          } else {
            // Log failed login - inactive account
            auditLog.log({
              action: 'login',
              actorType: 'user',
              actorId: res.user.id,
              actorName: res.user.name || res.user.fullName || res.user.username || undefined,
              actorEmail: res.user.email,
              status: 'failure',
              severity: 'warning',
              message: 'Login attempt with inactive account',
            });
            setError("Your account is inactive. Please contact support.");
            authHelpers.logout(); // Clear auth store if inactive
          }
        } else {
          // Log failed login - invalid OTP
          auditLog.log({
            action: 'login',
            actorType: 'user',
            actorEmail: email,
            status: 'failure',
            severity: 'warning',
            message: 'Login failed: Invalid or expired OTP',
          });
          setError("Invalid or expired OTP. Please try again.");
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const resendOtp = async () => {
    if (!email) return;
    if (resendCooldown > 0) {
      setInfo(`Please wait ${resendCooldown}s before resending.`);
      return;
    }
    if (resendCount >= MAX_RESENDS) {
      setError("You have reached the maximum number of resends. Please try again later or contact support.");
      return;
    }

    setError(null);
    setInfo(null);
    try {
      setLoading(true);
      const res = await authHelpers.requestOTP(email.toLowerCase().trim());
      if (res.success && res.otpId) {
        // Log OTP resend
        auditLog.log({
          action: 'otp_resend',
          actorType: 'user',
          actorEmail: email.toLowerCase().trim(),
          status: 'success',
          severity: 'info',
          message: 'OTP resent',
        });
        setOtpId(res.otpId);
        setInfo("A new OTP has been sent to your email.");
        setResendCooldown(RESEND_COOLDOWN);
        setResendCount((c) => c + 1);
      } else {
        // Log failed OTP resend
        auditLog.log({
          action: 'otp_resend',
          actorType: 'user',
          actorEmail: email.toLowerCase().trim(),
          status: 'failure',
          severity: 'error',
          message: 'OTP resend failed',
        });
        setError("Could not resend OTP. Please try again later.");
      }
    } finally {
      setLoading(false);
    }
  };

  // Pull a human-readable message out of a PocketBase/Client error, whatever
  // shape it arrives in, so we can tell "not approved" apart from "cancelled".
  const errMessage = (err: any): string =>
    err?.response?.message ||
    err?.data?.message ||
    err?.message ||
    "";

  // Unapproved account (no LISA record, or a record with status=false): tell the
  // user clearly why they can't in, instead of a silent redirect or a raw error.
  const redirectToRequestAccess = (email?: string) => {
    toast.error("This email isn't registered with LISA. Please request access below.");
    router.push(email ? `/login/request?email=${encodeURIComponent(email)}` : "/login/request");
  };

  const onOAuthSuccess = (providerName: "Google" | "Microsoft", user: any) => {
    // Same access gate as OTP: only users with status=true may enter. The
    // server hook (pb_hooks/oauth2_access_gate.pb.js) already blocks
    // unapproved users before a record is created; this is a defensive
    // fallback for environments where the hook isn't deployed yet.
    if (user.status) {
      auditLog.log({
        action: 'login',
        actorType: 'user',
        actorId: user.id,
        actorName: user.name || user.fullName || user.username || undefined,
        actorEmail: user.email,
        status: 'success',
        severity: 'info',
        message: `User logged in successfully via ${providerName}`,
      });
      router.push("/dashboard");
    } else {
      auditLog.log({
        action: 'login',
        actorType: 'user',
        actorId: user.id,
        actorName: user.name || user.fullName || user.username || undefined,
        actorEmail: user.email,
        status: 'failure',
        severity: 'warning',
        message: `${providerName} login with unauthorized/inactive account — sent to request access`,
      });
      authHelpers.logout(); // never keep a session for an unauthorized user
      redirectToRequestAccess(user.email);
    }
  };

  const onOAuthFailure = (
    providerName: "Google" | "Microsoft",
    res: { cancelled?: boolean; blocked?: boolean; error?: any },
  ) => {
    const msg = errMessage(res.error);
    // The server access-gate hook rejects unapproved/new identities with a
    // message starting "oauth2_not_authorized" — treat that as "go request
    // access", not as an error. No record was created server-side.
    if (msg.includes("oauth2_not_authorized") || msg.includes("not approved")) {
      auditLog.log({
        action: 'login',
        actorType: 'user',
        status: 'failure',
        severity: 'warning',
        message: `${providerName} login denied — account not approved, sent to request access`,
      });
      authHelpers.logout(); // clear any partial state, just in case
      redirectToRequestAccess();
    } else if (res.cancelled) {
      setError(`${providerName} sign-in was cancelled. Please try again.`);
    } else if (res.blocked) {
      setError(`The ${providerName} sign-in popup was blocked. Please allow pop-ups for this site and try again.`);
    } else {
      auditLog.log({
        action: 'login',
        actorType: 'user',
        status: 'failure',
        severity: 'warning',
        message: `${providerName} sign-in failed`,
      });
      setError(`${providerName} sign-in failed. Please try again.`);
    }
  };

  const onGoogle = async () => {
    setError(null);
    setInfo(null);
    try {
      setGoogleLoading(true);
      const res = await authHelpers.loginWithGoogle();
      if (res.success && res.user) {
        onOAuthSuccess("Google", res.user);
      } else {
        onOAuthFailure("Google", res);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const onMicrosoft = async () => {
    setError(null);
    setInfo(null);
    try {
      setMicrosoftLoading(true);
      const res = await authHelpers.loginWithMicrosoft();
      if (res.success && res.user) {
        onOAuthSuccess("Microsoft", res.user);
      } else {
        onOAuthFailure("Microsoft", res);
      }
    } finally {
      setMicrosoftLoading(false);
    }
  };

  const onChangeEmail = () => {
    setStep("email");
    setOtp("");
    setOtpId(null);
    // Reset resend controls for a new email entry
    setResendCooldown(0);
    setResendCount(0);
  };

  return (
    <form className={cn("flex flex-col gap-6", className)} onSubmit={onSubmit} {...props}>
      <div className="flex flex-col items-center gap-6 text-center">
        <h1 className="text-5xl font-normal">Welcome</h1>
        <p className="text-muted-foreground text-sm text-balance">
          Enter your email to receive a one-time password.
        </p>
      </div>

      <div className="grid gap-6 mt-4">
        {step === "email" ? (
          <div className="grid gap-3">
            <Input
              id="email"
              type="email"
              placeholder="Email Address"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={loading}
            />
          </div>
        ) : (
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="otp">Enter OTP</Label>
              <button
                type="button"
                className="text-xs underline underline-offset-4 text-muted-foreground"
                onClick={onChangeEmail}
                disabled={loading}
              >
                Change email
              </button>
            </div>
            <InputOTP
              maxLength={6}
              value={otp}
              onChange={(value) => setOtp(value)}
              disabled={loading}
              containerClassName="w-full"
            >
              <InputOTPGroup className="w-full justify-between">
                <InputOTPSlot index={0} className="flex-1 h-12 text-lg" />
                <InputOTPSlot index={1} className="flex-1 h-12 text-lg" />
                <InputOTPSlot index={2} className="flex-1 h-12 text-lg" />
              </InputOTPGroup>
              <InputOTPSeparator />
              <InputOTPGroup className="w-full justify-between">
                <InputOTPSlot index={3} className="flex-1 h-12 text-lg" />
                <InputOTPSlot index={4} className="flex-1 h-12 text-lg" />
                <InputOTPSlot index={5} className="flex-1 h-12 text-lg" />
              </InputOTPGroup>
            </InputOTP>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Sent to {email}</p>
              <button
                type="button"
                className="text-xs underline underline-offset-4 disabled:no-underline disabled:text-muted-foreground/70"
                onClick={resendOtp}
                disabled={loading || resendCooldown > 0 || resendCount >= MAX_RESENDS}
              >
                {resendCooldown > 0
                  ? `Resend OTP (${resendCooldown}s)`
                  : resendCount >= MAX_RESENDS
                    ? "Resend limit reached"
                    : "Resend OTP"}
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>
                {resendCooldown > 0
                  ? `You can resend in ${resendCooldown}s.`
                  : `Resends left: ${Math.max(0, MAX_RESENDS - resendCount)}`}
              </span>
            </div>
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertCircleIcon className="h-4 w-4" />
            <AlertTitle>
              {error}
            </AlertTitle>
          </Alert>
        )}
        {info && !error && (
          <Alert variant="default">
            <CheckCircleIcon className="h-4 w-4" />
            <AlertTitle>
              {info}
            </AlertTitle>
          </Alert>
        )}

        <Button type="submit" className="w-full bg-primary hover:bg-primary/90 text-white" size="lg" disabled={loading || googleLoading || microsoftLoading}>
          {loading ? "Please wait..." : step === "email" ? "Continue" : "Verify OTP"}
        </Button>

        {step === "email" && (
          <>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              <span>or</span>
              <span className="h-px flex-1 bg-border" />
            </div>

            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              onClick={onGoogle}
              disabled={loading || googleLoading || microsoftLoading}
            >
              <GoogleIcon className="h-4 w-4" />
              {googleLoading ? "Connecting to Google..." : "Continue with Google"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              onClick={onMicrosoft}
              disabled={loading || googleLoading || microsoftLoading}
            >
              <MicrosoftIcon className="h-4 w-4" />
              {microsoftLoading ? "Connecting to Microsoft..." : "Continue with Microsoft"}
            </Button>
          </>
        )}
      </div>

      <div className="text-center text-sm">
        Don&apos;t have access?{" "}
        <a href="/login/request" className="underline underline-offset-4">
          Request now
        </a>
      </div>
    </form>
  );
}
