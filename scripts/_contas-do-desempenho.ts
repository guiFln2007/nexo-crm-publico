// Ponte para `scripts/conferir-unificacao.mjs`.
//
// A conferência precisa calcular Desempenho e Comissões com as MESMAS funções
// que a rota usa — recalcular à mão num script provaria que duas contas
// diferentes dão números diferentes, e não que a unificação não mexeu em
// nada. Elas são TypeScript e vivem em `lib/`, então este arquivo existe só
// para o esbuild ter um ponto de entrada.
export { calcularDesempenho } from "@/lib/desempenho";
export { calcularComissoes } from "@/lib/comissao";
export { depoisDoReset, semArquivados } from "@/lib/reset";
export { upgradeState } from "@/lib/operations";
