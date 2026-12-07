"use client"

import { useState } from "react"

/** A password field with a show and hide toggle. Takes every input prop except `type`. */
export function PasswordInput({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="wi-password">
      <input type={visible ? "text" : "password"} className={className ?? "wi-input"} {...props} />
      <button
        type="button"
        className="wi-toggle"
        aria-controls={props.id}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? "HIDE" : "SHOW"}
      </button>
    </div>
  )
}
