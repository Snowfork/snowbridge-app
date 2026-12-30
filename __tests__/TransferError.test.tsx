import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { toPolkadotV2 } from "@snowbridge/api";
import { TransferError } from "@/components/transfer/TransferError";
import { createStepsFromPlan } from "@/utils/sendToken";
import type { ValidationData, ValidationResult } from "@/utils/types";

afterEach(cleanup);

function blocked() {
  const registry = { environment: "polkadot_mainnet", ethChainId: 1 };
  const formData = { sourceAccount: "test-sender", token: "test-token" };
  const data = {
    assetRegistry: registry,
    source: { kind: "ethereum", id: 1 },
    destination: { kind: "polkadot" },
    formData,
    amountInSmallestUnit: 10n,
  } as ValidationData;
  const failure = {
    kind: toPolkadotV2.ValidationKind.Error,
    reason: toPolkadotV2.ValidationReason.InsufficientEther,
    message: "Insufficient ether to submit transaction.",
  };
  const result = {
    kind: "ethereum->polkadot",
    success: false,
    input: {
      registry,
      sourceAccount: formData.sourceAccount,
      tokenAddress: formData.token,
      amount: 10n,
    },
    data: {
      etherBalance: 1000000000000000n,
      feeInfo: { totalTxCost: 3000000000000001n },
    },
    logs: [failure],
  };
  const plan = createStepsFromPlan(data, result as ValidationResult);
  return { data, plan };
}

test("shows the exact ETH difference and leaves retrying to the sender", () => {
  const back = vi.fn();
  render(<TransferError {...blocked()} onBack={back} />);
  expect(screen.getByText("0.002000000000000001 ETH")).toBeInTheDocument();
  const toggle = screen.getByText("Have ETH on another network?");
  expect(toggle.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(toggle);
  expect(toggle.closest("details")).toHaveAttribute("open");
  const links = screen.getAllByRole("link");
  expect(links.map((a) => a.getAttribute("href"))).toEqual([
    "https://www.bitpont.com/bridge/base/eth/ethereum/eth/#bridgeTicket",
    "https://www.bitpont.com/bridge/arbitrum/eth/ethereum/eth/#bridgeTicket",
    "https://www.bitpont.com/bridge/optimism/eth/ethereum/eth/#bridgeTicket",
  ]);
  for (const a of links)
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  expect(back).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(back).toHaveBeenCalledOnce();
});

test("hides funding options on other networks, changed inputs or other failures", () => {
  const { data, plan } = blocked();
  const { rerender, container } = render(
    <TransferError data={data} plan={plan} />,
  );
  for (const change of [
    { source: { ...data.source, id: 11155111 } },
    { assetRegistry: { ...data.assetRegistry, environment: "local_e2e" } },
    { formData: { ...data.formData, sourceAccount: "another" } },
    { amountInSmallestUnit: 11n },
  ]) {
    rerender(<TransferError plan={plan} data={{ ...data, ...change }} />);
    expect(container.querySelector("details")).toBeNull();
  }
  rerender(<TransferError data={data} plan={{ ...plan, errors: [] }} />);
  expect(container.querySelector("details")).toBeNull();
  if (plan.plan.kind !== "ethereum->polkadot") throw Error("Unexpected route");
  plan.plan.logs.push({
    kind: toPolkadotV2.ValidationKind.Error,
    reason: toPolkadotV2.ValidationReason.DryRunFailed,
    message: "Other failure",
  });
  rerender(<TransferError data={data} plan={plan} />);
  expect(container.querySelector("details")).toBeNull();
  plan.plan.logs.pop();
  plan.plan.data.etherBalance = plan.plan.data.feeInfo!.totalTxCost;
  rerender(<TransferError data={data} plan={plan} />);
  expect(container.querySelector("details")).toBeNull();
  plan.plan.data.etherBalance = 0n;
  plan.plan.data.feeInfo = undefined;
  rerender(<TransferError data={data} plan={plan} />);
  expect(container.querySelector("details")).toBeNull();
});
