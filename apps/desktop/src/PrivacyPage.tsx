import LegalCenterPage, { type LegalCenterPageProps } from "./LegalCenterPage";

/**
 * Wrapper retrocompatível para a Política de Privacidade dentro do Centro Legal & Privacidade.
 */
export default function PrivacyPage(props: Omit<LegalCenterPageProps, "initialTab">) {
  return <LegalCenterPage {...props} initialTab="privacidade" />;
}
