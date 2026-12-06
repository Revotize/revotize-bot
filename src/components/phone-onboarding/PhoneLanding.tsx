import { lazy, Suspense } from "react";
import { phoneWidth } from "@/lib/phone-onboarding";
import { usePhoneLanding } from "./use-phone-landing";

const loadSettingUp = () => import("./PhoneSettingUp");
const PhoneSettingUp = lazy(async () => ({ default: (await loadSettingUp()).PhoneSettingUp }));
const PhoneHome = lazy(async () => ({ default: (await import("./PhoneHome")).PhoneHome }));
if (phoneWidth()) void loadSettingUp();

/** A phone's Setting up and Home screens over the app; nothing at desktop widths. */
export function PhoneLanding({ phone, loaded, onChats }: { phone: boolean; loaded: boolean; onChats: () => void }) {
  const { cover, shown } = usePhoneLanding(phone, loaded);
  if (!cover) return null;
  return <Suspense fallback={null}>{cover === "setup" ? <PhoneSettingUp onShown={shown} /> : <PhoneHome onChats={onChats} />}</Suspense>;
}
