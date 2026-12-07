"use client"

import { AlertCircleIcon, EyeIcon, ShieldCheckIcon, WrenchIcon } from "lucide-react"
import { useState } from "react"

import { GoogleLogo } from "@/components/icons/google-logo"
import { Spinner } from "@/components/ui/spinner"
import { BRAND } from "@/config/brand"
import { safeNext } from "@/lib/auth/safe-next"
import { postJson } from "@/lib/client/fetch"

import { AuthHeader } from "./auth-shell"
import { PasswordInput } from "./password-input"
import { emailError, messageOf } from "./validate"

type Errors = { email?: string; password?: string }
type DemoRole = "admin" | "manager" | "viewer"

const DEMO_ROLES: { role: DemoRole; label: string; description: string; icon: typeof ShieldCheckIcon }[] = [
  { role: "admin", label: "Admin", description: "Everything, including users and roles", icon: ShieldCheckIcon },
  { role: "manager", label: "Manager", description: "Operate: update orders, tickets, restock", icon: WrenchIcon },
  { role: "viewer", label: "Viewer", description: "Read-only; changes are refused", icon: EyeIcon },
]


export function SignInForm({ next, demoEnabled, googleEnabled = false, initialError }: { next?: string; demoEnabled: boolean; googleEnabled?: boolean; initialError?: string }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | undefined>(initialError)
  const [pending, setPending] = useState<"password" | DemoRole | null>(null)

  function enter() {
    // A full navigation, so the server renders the shell with the new session.
    window.location.assign(safeNext(next))
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const found: Errors = { email: emailError(email), password: password ? undefined : "Enter your password." }
    setErrors(found)
    setFormError(undefined)
    if (found.email || found.password) {
      event.currentTarget.querySelector<HTMLElement>(`#${found.email ? "sign-in-email" : "sign-in-password"}`)?.focus()
      return
    }
    setPending("password")
    try {
      await postJson("/api/auth/sign-in", { email: email.trim(), password })
      enter()
    } catch (error) {
      setFormError(messageOf(error))
      setPending(null)
    }
  }

  async function demo(role: DemoRole) {
    setFormError(undefined)
    setPending(role)
    try {
      await postJson("/api/auth/demo", { role })
      enter()
    } catch (error) {
      setFormError(messageOf(error))
      setPending(null)
    }
  }

  return (
    <>
      <AuthHeader
        title={
          <>
            START YOUR
            <br />
            ENGINE.
          </>
        }
        description={`Sign in to ${BRAND.name} with your work account, or take a test drive with a demo role.`}
      />
      {formError && (
        <p className="wi-auth-alert" role="alert">
          <AlertCircleIcon aria-hidden />
          {formError}
        </p>
      )}
      {demoEnabled && (
        <>
          <p className="wi-auth-section-label" id="wi-driver-label">
            CHOOSE YOUR DRIVER
          </p>
          <div className="wi-role-list" role="group" aria-labelledby="wi-driver-label">
            {DEMO_ROLES.map(({ role, label, description, icon: Icon }) => (
              <button key={role} type="button" className="wi-role" disabled={pending !== null} aria-busy={pending === role || undefined} onClick={() => demo(role)}>
                <span className="wi-role-icon" aria-hidden>
                  {pending === role ? <Spinner /> : <Icon />}
                </span>
                <span>
                  <strong>Continue as {label}</strong>
                  <small>{description}</small>
                </span>
                <span className="wi-role-arrow" aria-hidden>
                  ↗
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {googleEnabled && (
        // A plain link: the server redirects to Google and back, so no script is involved.
        <a className="wi-google" href={`/api/auth/google?next=${encodeURIComponent(safeNext(next))}`} aria-disabled={pending !== null || undefined}>
          <GoogleLogo />
          Continue with Google
        </a>
      )}
      {(demoEnabled || googleEnabled) && <div className="wi-divider">OR WITH EMAIL</div>}
      <form noValidate onSubmit={onSubmit} className="wi-email-form">
        <div className="wi-field">
          <label htmlFor="sign-in-email">Email</label>
          <input
            id="sign-in-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@company.com"
            className="wi-input"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
              setErrors((current) => ({ ...current, email: undefined }))
            }}
            aria-invalid={!!errors.email || undefined}
            aria-describedby={errors.email ? "sign-in-email-error" : undefined}
          />
          {errors.email && (
            <p id="sign-in-email-error" className="wi-auth-error">
              {errors.email}
            </p>
          )}
        </div>
        <div className="wi-field">
          <label htmlFor="sign-in-password">Password</label>
          <PasswordInput
            id="sign-in-password"
            name="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
              setErrors((current) => ({ ...current, password: undefined }))
            }}
            aria-invalid={!!errors.password || undefined}
            aria-describedby={errors.password ? "sign-in-password-error" : undefined}
          />
          {errors.password && (
            <p id="sign-in-password-error" className="wi-auth-error">
              {errors.password}
            </p>
          )}
        </div>
        <button type="submit" className="wi-submit" disabled={pending !== null}>
          {pending === "password" ? "SIGNING IN…" : "SIGN IN"}
          <span aria-hidden>{pending === "password" ? <Spinner /> : "↗"}</span>
        </button>
      </form>
    </>
  )
}
