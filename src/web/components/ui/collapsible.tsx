"use client";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";

function Collapsible({ ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger({ ...props }: CollapsiblePrimitive.Trigger.Props) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />;
}

function CollapsibleContent({ className, ...props }: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-content"
      className={cn(
        "-mx-1 -mb-1 h-(--collapsible-panel-height) overflow-hidden px-1 pb-1 transition-[height,opacity] duration-[220ms] ease-snappy data-ending-style:h-0 data-ending-style:opacity-0 data-ending-style:duration-[160ms] data-starting-style:h-0 data-starting-style:opacity-0 motion-reduce:transition-opacity motion-reduce:duration-150 motion-reduce:data-ending-style:h-auto motion-reduce:data-starting-style:h-auto",
        className,
      )}
      {...props}
    />
  );
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
