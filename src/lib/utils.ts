// `cn` joins class names and lets later Tailwind classes win. shadcn components
// import it from the `cn` package; components from other registries (Aceternity,
// Magic UI…) import it from here, so both get the same helper.
export { cn } from "cn";
