"use client"

import { AlertCircleIcon, EyeIcon, ShieldCheckIcon, WrenchIcon } from "lucide-react"
import { useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { BRAND } from "@/config/brand"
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

/** Only same-site paths are followed after sign-in, never another origin. */
function safeNext(next: string | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/overview"
}

export function SignInForm({ next, demoEnabled }: { next?: string; demoEnabled: boolean }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string>()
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
      <AuthHeader title={`Sign in to ${BRAND.name}`} description="Use your work account, or explore with a demo role." />
      {formError && (
        <Alert variant="destructive" className="mb-5">
          <AlertCircleIcon />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      {demoEnabled && (
        <>
          <div className="flex flex-col gap-2">
            {DEMO_ROLES.map(({ role, label, description, icon: Icon }) => (
              <Button key={role} type="button" variant="outline" className="h-auto justify-start gap-3 py-2.5 text-start" disabled={pending !== null} onClick={() => demo(role)}>
                {pending === role ? <Spinner /> : <Icon />}
                <span className="flex flex-col">
                  <span className="font-medium">Continue as {label}</span>
                  <span className="text-xs font-normal text-muted-foreground">{description}</span>
                </span>
              </Button>
            ))}
          </div>
          <FieldSeparator className="my-6">or with email</FieldSeparator>
        </>
      )}
      <form noValidate onSubmit={onSubmit}>
        <FieldGroup className="gap-5">
          <Field data-invalid={!!errors.email || undefined}>
            <FieldLabel htmlFor="sign-in-email">Email</FieldLabel>
            <Input
              id="sign-in-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              className="h-9"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                setErrors((current) => ({ ...current, email: undefined }))
              }}
              aria-invalid={!!errors.email || undefined}
              aria-describedby={errors.email ? "sign-in-email-error" : undefined}
            />
            <FieldError id="sign-in-email-error">{errors.email}</FieldError>
          </Field>
          <Field data-invalid={!!errors.password || undefined}>
            <FieldLabel htmlFor="sign-in-password">Password</FieldLabel>
            <PasswordInput
              id="sign-in-password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value)
                setErrors((current) => ({ ...current, password: undefined }))
              }}
              aria-invalid={!!errors.password || undefined}
              aria-describedby={errors.password ? "sign-in-password-error" : undefined}
            />
            <FieldError id="sign-in-password-error">{errors.password}</FieldError>
          </Field>
          <Button type="submit" size="lg" className="h-9 w-full" disabled={pending !== null}>
            {pending === "password" && <Spinner data-icon="inline-start" />}
            {pending === "password" ? "Signing in" : "Sign in"}
          </Button>
        </FieldGroup>
      </form>
    </>
  )
}
