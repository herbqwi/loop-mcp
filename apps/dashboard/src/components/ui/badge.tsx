import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium tracking-wide",
  {
    variants: {
      variant: {
        default: "bg-[hsl(var(--primary)/0.2)] text-[hsl(var(--foreground))]",
        secondary: "bg-[hsl(var(--secondary)/0.2)] text-[hsl(var(--foreground))]",
        outline: "border border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

function Badge(props: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof badgeVariants>) {
  const { className, variant, ...badgeProps } = props;
  return <div className={cn(badgeVariants({ variant }), className)} {...badgeProps} />;
}

export { Badge };
