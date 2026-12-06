import type { Metadata } from "next";
import { AdditionalShopRegistrationPage } from "@/components/onboarding/shop-registration-page";

export const metadata: Metadata = { title: "Cadastrar nova barbearia", referrer: "no-referrer" };

export default function Page() {
  return <AdditionalShopRegistrationPage />;
}
