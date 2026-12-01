// O tema escolhido entra antes de a página pintar, para não piscar no tema do sistema. É
// script comum (não módulo), carregado no head. O resto da troca de tema mora em tela.mjs.
try {
  const tema = globalThis.localStorage?.getItem('garimpo.tema')
  if (tema === 'claro' || tema === 'escuro') globalThis.document?.documentElement.setAttribute('data-tema', tema)
} catch {
  // silêncio declarado: sem armazenamento local, vale o tema do sistema
}
