# Bingo Helper

Aplicativo web (PWA) para fotografar cartelas de bingo **5×5 (75 bolas, B-I-N-G-O)**, ler os números automaticamente direto no navegador com **Tesseract.js** (100% local, sem necessidade de chave de API) e conferir várias cartelas ao mesmo tempo em tempo real.

## Funcionalidades

- **Escaneamento pela câmera ou galeria (OCR local)**:
  - Captura direta pela câmera ao vivo com guia visual 5×5 ou envio de foto/galeria.
  - Recorte interativo com 4 cantos arrastáveis, rotação 90° e ajuste de margem de bordas.
  - Pré-processamento por célula em `<canvas>` (escala de cinza, limiarização de Otsu, detecção de fundo escuro e limpeza de linhas da grade) + leitura dupla com `tesseract.js`.
  - Tela de conferência célula a célula com recorte original da foto e alertas automáticos para números fora da faixa de cada coluna (`B: 1–15`, `I: 16–30`, `N: 31–45`, `G: 46–60`, `O: 61–75`) ou duplicados.
  - Botão **Usar Foto de Exemplo** para testar o fluxo completo de OCR sem precisar de uma cartela física na hora.
- **Conferência rápida de múltiplas cartelas**:
  - Digite o número cantado (`1` a `75`) e pressione `Enter` para validar automaticamente em todas as suas cartelas.
  - Feedback imediato informando em quais cartelas o número foi encontrado, com botão de desfazer e histórico dos números sorteados.
  - **Tabela completa 1–75** para conferir ou marcar/desmarcar qualquer bola com um clique.
- **Alertas de vitória e "Por 1!"**:
  - Suporte a 5 modos de rodada: **Tradicional** (linha, coluna ou diagonal), **Cartela Cheia**, **Linha Horizontal**, **Quatro Cantos** e **Cruzamento em X**.
  - Destaca exatamente qual número falta quando alguma cartela fica por 1 bola para bater, além de banner comemorativo e aviso sonoro opcional quando der **BINGO**.
- **Persistência automática e PWA**:
  - Salva cartelas, números sorteados e preferências no `localStorage`.
  - Manifesto e Service Worker configurados para instalação na tela inicial do celular.

## Como rodar localmente

```bash
npm install
npm run dev
```

## Scripts disponíveis

- `npm run dev` — inicia o servidor de desenvolvimento Vite.
- `npm run build` — verifica tipos TypeScript e gera o bundle de produção em `dist/`.
- `npm run test` — executa os testes unitários com Vitest.
- `npm run lint` — executa a análise estática com Oxlint.
