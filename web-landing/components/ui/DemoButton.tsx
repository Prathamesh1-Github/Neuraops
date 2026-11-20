"use client";

import type { ComponentProps } from "react";
import { Button } from "./Button";
import { DEMO_EVENT } from "@/lib/constants/site";

/** Any "Request a Demo" control: opens the single demo dialog mounted on the page. */
export function DemoButton({ onClick, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      {...props}
      aria-haspopup="dialog"
      onClick={(e) => {
        onClick?.(e);
        window.dispatchEvent(new CustomEvent(DEMO_EVENT));
      }}
    />
  );
}
