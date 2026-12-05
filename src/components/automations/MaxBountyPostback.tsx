import { useState } from "react";

import { maxBountyPostbackUrl } from "../../../shared/maxbounty";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

/** The webhook's address as a MaxBounty postback URL, with MaxBounty's macros already in place. */
export function MaxBountyPostback({ endpointUrl, secret, onCopyFailed }: { endpointUrl: string; secret: string; onCopyFailed: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(maxBountyPostbackUrl(endpointUrl, secret)) !== "copied") { onCopyFailed(); return; }
    setCopied(true);
    setTimeout(() => setCopied(false), 1_800);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="maxbounty-postback">
      <span className="min-w-0">{t("automations.maxbounty.hint")}</span>
      <button type="button" aria-label={t("automations.maxbounty.copyLabel")} onClick={() => void copy()} className="rounded-md px-1.5 py-0.5 font-medium text-ink hover:bg-raised">
        {copied ? t("automations.address.copied") : t("automations.maxbounty.copy")}
      </button>
    </div>
  );
}
