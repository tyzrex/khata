import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm leading-none font-medium tracking-[-0.01em] whitespace-nowrap transition-colors duration-200 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none active:opacity-70 disabled:opacity-40 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary-active",
        outline:
          "border-border bg-card text-foreground shadow-xs hover:bg-secondary aria-expanded:bg-secondary",
        secondary:
          "bg-accent text-accent-foreground hover:bg-accent/70",
        dark: "bg-display text-background hover:opacity-85",
        ghost:
          "rounded-none px-0 text-muted-foreground hover:text-display aria-expanded:text-display",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20",
        link: "rounded-none px-0 text-[0.875rem] tracking-normal text-interactive underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-10 gap-2 px-4 text-[13px] md:h-9 md:px-3.5 has-data-[icon=inline-end]:pr-4 has-data-[icon=inline-start]:pl-4",
        xs: "h-8 gap-1 px-2.5 text-xs md:h-7 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-9 gap-1.5 px-3 text-[13px] md:h-8 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        lg: "h-11 gap-2 px-5 text-sm md:h-10 has-data-[icon=inline-end]:pr-6 has-data-[icon=inline-start]:pl-5",
        icon: "size-10 px-0 md:size-9 [&_svg:not([class*='size-'])]:size-4",
        "icon-xs": "size-8 px-0 md:size-7 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-9 px-0 md:size-8",
        "icon-lg": "size-11 px-0 md:size-10",
      },
    },
    compoundVariants: [
      { variant: ["ghost", "link"], size: ["default", "xs", "sm", "lg"], className: "h-auto min-h-8 px-0" },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
