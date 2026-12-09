import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "Acesso operacional — Eloop Token" },
    { name: "description", content: "Acesso ao aplicativo operacional Eloop Token para rastreabilidade de resíduos eletrônicos." },
    { property: "og:title", content: "Acesso operacional — Eloop Token" },
    { property: "og:description", content: "Operação e rastreabilidade de resíduos eletrônicos no Eloop Token." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  beforeLoad: () => {
    throw redirect({ to: "/login" });
  },
});
