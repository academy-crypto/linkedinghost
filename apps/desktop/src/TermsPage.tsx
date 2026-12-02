import LegalCenterPage, { type LegalCenterPageProps } from "./LegalCenterPage";

/**
 * Wrapper retrocompatível para os Termos de Utilização dentro do Centro Legal & Privacidade.
 */
export default function TermsPage(props: Omit<LegalCenterPageProps, "initialTab">) {
  return <LegalCenterPage {...props} initialTab="termos" />;
}
