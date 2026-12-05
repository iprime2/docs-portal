import { CircleAlert, Eye, FolderDown, Search, ShieldCheck, SlidersHorizontal, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Logo } from "../logo";
import { SignInButton } from "./sign-in-button";

export const metadata: Metadata = { title: "Sign in · Docs" };

const MESSAGES: Record<string, string> = {
  AccessDenied: "That GitHub account is not allowed here.",
};

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Search, title: "Find anything", text: "Search every file and folder by name." },
  { icon: Eye, title: "Preview instantly", text: "PDFs, photos and notes open in the browser." },
  { icon: FolderDown, title: "Save a whole folder", text: "Zip a folder straight to your phone." },
  { icon: SlidersHorizontal, title: "Compress and convert", text: "Shrink PDFs and photos on the device." },
];

const HEADLINE = "Your documents, a tap away";
const SUBHEAD = "A private library with one key. Find, preview and save any file in seconds.";

/**
 * Public, so it says nothing about whose library this is or what is in it: no names, no file names, no
 * repository. Also next-auth's error page (`?error=`).
 */
export default function SignInPage({ searchParams }: PageProps<"/signin">) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <BrandPanel />
      <div className="flex flex-col px-6 py-10 sm:px-10">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">
          <div className="text-center lg:hidden">
            <Logo className="mx-auto mb-6 size-14 drop-shadow-sm" />
            <h1 className="text-3xl font-semibold tracking-tight text-balance">{HEADLINE}</h1>
            <p className="mt-3 text-muted-foreground text-pretty">{SUBHEAD}</p>
          </div>
          <div className="hidden lg:block">
            <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
            <p className="mt-2 text-sm text-muted-foreground">Use the GitHub account that owns this library.</p>
          </div>
          <div className="mt-8 space-y-4">
            <Suspense fallback={<Skeleton className="h-12 rounded-md" />}>
              <SignInForm searchParams={searchParams} />
            </Suspense>
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground lg:justify-start">
              <ShieldCheck className="size-3.5" />
              Owner only. Every other account is turned away.
            </p>
          </div>
          <ul className="mt-12 grid grid-cols-2 gap-x-4 gap-y-6 lg:hidden">
            {FEATURES.map((f) => (
              <Feature key={f.title} {...f} />
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}

async function SignInForm({ searchParams }: Pick<PageProps<"/signin">, "searchParams">) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const error = one(params.error);
  const callbackUrl = one(params.callbackUrl);
  return (
    <>
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          {MESSAGES[error] ?? "Sign-in failed. Try again."}
        </p>
      )}
      {/* only same-site paths: next-auth checks this too */}
      <SignInButton callbackUrl={callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/browse"} />
    </>
  );
}

function Feature({ icon: Icon, title, text, dark = false }: { icon: LucideIcon; title: string; text: string; dark?: boolean }) {
  return (
    <li className="flex flex-col gap-2 lg:flex-row lg:gap-3">
      <span className={dark ? "flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white" : "flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"}>
        <Icon className="size-4.5" />
      </span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className={dark ? "mt-0.5 block text-sm text-white/60" : "mt-0.5 block text-sm text-muted-foreground"}>{text}</span>
      </span>
    </li>
  );
}

/** Wide screens only: the headline, the features and a drawing of the app made of blank bars (no file names). */
function BrandPanel() {
  return (
    <section className="relative hidden overflow-hidden border-r border-white/10 bg-zinc-950 p-10 text-white lg:flex lg:flex-col xl:p-14">
      <div aria-hidden className="pointer-events-none absolute -top-40 -left-40 size-[36rem] rounded-full bg-blue-600/25 blur-3xl" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgb(255_255_255/0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.04)_1px,transparent_1px)] mask-[radial-gradient(ellipse_at_top_left,black,transparent_70%)] bg-size-[48px_48px]"
      />
      <div className="relative flex items-center gap-2.5">
        <Logo className="size-9" />
        <span className="text-lg font-semibold tracking-tight">Docs</span>
      </div>
      <div className="relative mt-16 max-w-lg xl:mt-24">
        <h1 className="text-4xl font-semibold tracking-tight text-balance xl:text-5xl">{HEADLINE}</h1>
        <p className="mt-4 text-lg text-white/65 text-pretty">{SUBHEAD}</p>
        <ul className="mt-10 grid grid-cols-2 gap-x-6 gap-y-7">
          {FEATURES.map((f) => (
            <Feature key={f.title} {...f} dark />
          ))}
        </ul>
      </div>
      <AppSketch />
    </section>
  );
}

function AppSketch() {
  const bar = "rounded-full bg-white/15";
  return (
    <div aria-hidden className="relative mt-auto translate-y-10 pt-14">
      <div className="max-w-xl rounded-t-2xl border border-b-0 border-white/10 bg-white/[0.04] p-5 shadow-2xl backdrop-blur">
        <div className="flex h-10 items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-3">
          <Search className="size-4 text-white/40" />
          <span className={`${bar} h-2 w-32`} />
        </div>
        <div className="mt-4 flex gap-2">
          {["w-14", "w-16", "w-20"].map((w) => (
            <span key={w} className={`h-6 ${w} rounded-full border border-white/10 bg-white/5`} />
          ))}
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3">
          {["w-16", "w-12", "w-20"].map((w) => (
            <div key={w} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <span className="block size-7 rounded-md bg-blue-500/30" />
              <span className={`${bar} mt-3 block h-2 ${w}`} />
              <span className="mt-2 block h-1.5 w-10 rounded-full bg-white/10" />
            </div>
          ))}
        </div>
        <div className="mt-5 divide-y divide-white/10 rounded-xl border border-white/10 bg-white/5">
          {[
            ["bg-red-500/30", "w-40"],
            ["bg-violet-500/30", "w-28"],
            ["bg-sky-500/30", "w-36"],
          ].map(([tint, w]) => (
            <div key={w} className="flex items-center gap-3 px-3 py-2.5">
              <span className={`size-7 shrink-0 rounded-md ${tint}`} />
              <span className={`${bar} h-2 ${w}`} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
