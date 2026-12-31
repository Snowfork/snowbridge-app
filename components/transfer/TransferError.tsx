import { FC } from "react";
import { Button } from "../ui/button";
import { TransferPlanSteps, ValidationData } from "@/utils/types";
import { LucideAlertCircle } from "lucide-react";
import { forInterParachain, toEthereumV2, toPolkadotV2 } from "@snowbridge/api";
import { formatEther } from "ethers";

interface TransferErrorProps {
  message?: string;
  onBack?: () => Promise<unknown> | unknown;
  plan?: TransferPlanSteps;
  data?: ValidationData;
}

export function overrideMessage(
  error:
    | toEthereumV2.ValidationLog
    | toPolkadotV2.ValidationLog
    | forInterParachain.ValidationLog,
  data?: ValidationData,
) {
  switch (data?.source.kind) {
    case "ethereum": {
      const e = error as toPolkadotV2.ValidationLog;
      if (e.reason == toPolkadotV2.ValidationReason.InsufficientEther) {
        return "Insufficient ETH balance to pay transfer fees.";
      }
      break;
    }
  }
  return error.message;
}

function EtherShortfall({ plan, data }: TransferErrorProps) {
  const transfer = plan?.plan;
  if (
    !plan ||
    transfer?.kind !== "ethereum->polkadot" ||
    transfer.success !== false ||
    data?.source.kind !== "ethereum" ||
    data.source.id !== 1 ||
    data.destination.kind !== "polkadot" ||
    data.assetRegistry.environment !== "polkadot_mainnet" ||
    transfer.input.registry.ethChainId !== 1 ||
    transfer.input.sourceAccount !== data.formData.sourceAccount ||
    transfer.input.beneficiaryAccount !== data.formData.beneficiary ||
    transfer.input.destinationParaId !== data.destination.id ||
    transfer.input.amount !== data.amountInSmallestUnit ||
    transfer.input.tokenAddress !== data.formData.token ||
    plan.errors.length !== 1 ||
    transfer.logs.some(
      (log) =>
        log.kind === toPolkadotV2.ValidationKind.Error &&
        log.reason !== toPolkadotV2.ValidationReason.InsufficientEther,
    ) ||
    plan.errors[0].reason !== toPolkadotV2.ValidationReason.InsufficientEther
  ) {
    return null;
  }

  const { etherBalance, feeInfo } = transfer.data;
  if (!feeInfo || etherBalance < 0n || feeInfo.totalTxCost <= etherBalance) {
    return null;
  }

  return (
    <div className="w-full text-sm">
      <p className="break-words">
        Estimated shortfall on Ethereum:{" "}
        <strong>{formatEther(feeInfo.totalTxCost - etherBalance)} ETH</strong>.
        Fees can change. Fund the sending account and go back to check again.
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer">
          Have ETH on another network?
        </summary>
        <p className="my-2">
          A direct transfer from another Ethereum account may cost less. To
          compare a separate bridge on Bitpont, choose where the ETH is now.
          Check the recipient, minimum received, gas and provider fees. Bitpont
          may earn a fee. Wait for ETH to arrive on Ethereum before retrying.
        </p>
        <div className="flex flex-wrap gap-3">
          {["Base", "Arbitrum", "Optimism"].map((network) => (
            <a
              key={network}
              className="underline"
              href={`https://www.bitpont.com/bridge/${network.toLowerCase()}/eth/ethereum/eth/#bridgeTicket`}
              target="_blank"
              rel="noopener noreferrer"
            >
              From {network}
            </a>
          ))}
        </div>
      </details>
    </div>
  );
}

export const TransferError: FC<TransferErrorProps> = ({
  message,
  onBack,
  plan,
  data,
}) => {
  return (
    <div className="flex flex-col items-center gap-4 pt-4">
      <div className="w-full rounded-xl bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 p-4 overflow-hidden">
        <div className="flex items-start gap-3 min-w-0">
          <LucideAlertCircle className="text-red-800 dark:text-red-200 flex-shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-semibold text-red-800 dark:text-red-200">
              Transfer blocked
            </span>
            <span className="text-sm text-red-700 dark:text-red-300 break-words">
              {message}
            </span>
            {(plan?.errors ?? []).length > 0 && (
              <div className="mt-2">
                {(plan?.errors ?? []).map((e, i) => (
                  <div key={i} className="mt-1">
                    <span className="font-medium text-red-800 dark:text-red-200 break-words">
                      {overrideMessage(e, data)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <EtherShortfall plan={plan} data={data} />
      <div className="flex flex-col items-center gap-4">
        <Button variant="glass" onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  );
};
