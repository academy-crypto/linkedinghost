import LegalCenterPage, { type LegalCenterPageProps } from "./LegalCenterPage";

/**
 * Wrapper retrocompatível para o Acordo de Tratamento de Dados (DPA) dentro do Centro Legal & Privacidade.
 */
export default function DataProcessingPage(props: Omit<LegalCenterPageProps, "initialTab">) {
  return <LegalCenterPage {...props} initialTab="tratamento" />;
}
