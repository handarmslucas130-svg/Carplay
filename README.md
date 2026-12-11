# CarPlay Bridge (Android)

App para a tela do carro. **Tudo roda no próprio aparelho Android.** A interface fica
dentro do APK e o Android responde as chamadas pela ponte `AndroidBridge`. Não precisa
de placa Raspberry Pi, de servidor nem de rede local.

## O que o app faz

- **YouTube** na tela, com busca e atalhos salvos.
- **Espelhamento** de outra tela por um endereço de rede, se você tiver um servidor de tela.
- **Ajustes** para a chave da API do YouTube e o endereço do espelhamento.
- **Diagnóstico** com o log do app.
- Abre **sozinho** quando o aparelho liga, em tela cheia, e pode ser definido como a tela inicial.

## O que o app NÃO faz

**O APK não faz o carro mostrar o celular como CarPlay.** Isso exige que o aparelho se
apresente como um iPhone na porta USB e passe pela autenticação da Apple. Android não
tem esse modo disponível para um app comum. Não há código que resolva isso por APK.

Se o seu carro só aceita CarPlay por cabo, a tela do carro continua mostrando o iPhone.
O app trabalha na tela do próprio aparelho Android (central Android, tablet ou celular).

## Baixar o APK

Actions → APK → último build verde → Artifacts → **CarPlayBridge-apk**:

https://github.com/handarmslucas130-svg/Carplay/actions

O workflow roda com **Node.js 24** (`actions/setup-node` com `node-version: '24'`) e
`package.json` pede `"node": ">=24"`. Ele confere a interface, testa a ponte nativa,
compila com Gradle 8.7 e publica o APK.

## Motor automático

Em **Ajustes → Motor CarPlay**, a opção **Automático (detectar)** é o padrão. O app
procura motores conhecidos (`orangecar`, `carplayd`, `cpplay`, `carplay`) no PATH e em
`/opt/orangecar`, `/opt/carplayd`, `/usr/local/bin`, `/usr/bin` e `~/.local/bin`. O
primeiro encontrado inicia sozinho, com o log em **Diagnóstico**.

Se nada for encontrado, o app continua funcionando e avisa nos Ajustes. Para usar um
motor fora dessa lista, escolha **Comando manual** e escreva o comando completo.
**Desligado** impede o motor de iniciar.

No APK Android o motor não é usado: a interface e o YouTube rodam no próprio aparelho.

## Instalar e usar

1. Instale `CarPlayBridge.apk` no aparelho.
2. Abra o app. Ele já entra em tela cheia.
3. Vá em **Ajustes**, cole a chave da API do YouTube e salve.
4. Para o espelhamento, preencha o endereço do servidor de tela.

Para deixar o app como tela inicial do aparelho, use **Configurações → Tela inicial** e
escolha CarPlay Bridge.

### Chave da API do YouTube

1. Abra o Google Cloud Console e crie um projeto.
2. Ative **YouTube Data API v3**.
3. Crie uma chave de API e cole em Ajustes.

Sem chave, a busca fica desligada e só os atalhos salvos aparecem.

## Compilar você mesmo

```bash
node tools/check-web.mjs      # Node 24 ou superior
node tools/test-native.mjs
cd android && gradle assembleDebug
```

O APK sai em `android/app/build/outputs/apk/debug/app-debug.apk`.

## Estrutura

| Caminho | O que é |
| --- | --- |
| `web/` | Interface, vira asset do APK |
| `web/native.js` | Ponte entre a interface e o Java |
| `android/app/src/main/java/.../AppBridge.java` | Status, ajustes, YouTube e log |
| `android/app/src/main/java/.../MainActivity.java` | WebView em tela cheia |
| `android/app/src/main/java/.../BootReceiver.java` | Abre o app no boot |
| `tools/` | Conferência e teste com Node 24 |
| `server.py`, `install.sh`, `systemd/` | Versão antiga para placa Linux. Não é usada no APK |

## Segurança

Vídeo em movimento é infração de trânsito. Use YouTube com o carro parado ou para os
passageiros.

## Estado do teste

A interface e a ponte nativa foram executados e testados no Node 24, e o APK compila no
GitHub Actions. **Não instalei o APK em um aparelho**: o download do artefato pede login
no GitHub. O primeiro teste no aparelho é seu.
