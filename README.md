# CarPlay Bridge

Interface de tela para a central do HB20S. Roda numa placa Linux (Raspberry Pi ou
Orange Pi) ligada na porta USB do carro. A placa se passa por um iPhone, e a central
mostra a tela dela.

O projeto tem duas partes:

- **App da placa** (`server.py` + `web/`): serve a interface, inicia a sessão CarPlay sozinho e religa se cair.
- **App Android** (`android/`): mostra a mesma interface no celular ou numa central Android, ligado à placa pela rede local.

O APK é compilado pelo GitHub Actions. Veja **Baixar o APK** abaixo.

## O que este projeto NÃO faz

- Não instala nada na central do carro. A central não tem porta de rede nem aceita apps.
- Não quebra o bloqueio de vídeo do CarPlay. O vídeo é a tela da **placa**, não do iPhone.
- Não fala o protocolo CarPlay sozinho. Quem faz o link é um motor externo, de código aberto.

O motor é o **OrangeCar** (github.com/sbuysse/orangecar) ou o **carplayd**
(github.com/r58Playz/carplayd). O app chama o binário e lê o log dele. Sem um deles,
o app roda em modo simulado.

O APK **não** transforma um celular em iPhone. Android não tem o modo dispositivo USB
nem a autenticação que o CarPlay exige. O APK é a tela de controle da placa.

## Hardware

| Item | Observação |
| --- | --- |
| Orange Pi 5 Plus (8 GB) | Caminho mais testado pelo OrangeCar |
| Raspberry Pi 4 / 5 | Alternativa, depende do motor |
| Cartão microSD 32 GB | Sistema e cache |
| Fonte 12V → 5V 3A | Ligada na tomada 12V do carro |
| Cabo USB-C de dados | OTG, com suporte a modo device |

## Instalar na placa

```bash
sudo ./install.sh pi
```

O instalador copia o app para `/opt/carplay-bridge`, cria
`/etc/carplay-bridge/config.json`, instala o serviço `carplay-bridge.service` e põe o
Chromium em kiosk no autostart do desktop.

Depois abra `http://127.0.0.1:3001`, vá em **Ajustes** e preencha o comando do motor:

```
/opt/orangecar/carplay --transport wired
```

Reinicie com `sudo systemctl restart carplay-bridge`.

## Baixar o APK

Abra **Actions → APK → último build verde → Artifacts → CarPlayBridge-apk**:

https://github.com/handarmslucas130-svg/Carplay/actions

O APK também é gerado na raiz do build como `dist/CarPlayBridge.apk`.

Para preparar o build você mesmo:

```bash
node tools/check-web.mjs      # Node 24 ou superior
cd android && gradle assembleDebug
```

## Usar o APK

1. Instale o APK no celular ou na central Android.
2. Digite o endereço da placa, por exemplo `192.168.1.50:3001`.
3. Toque em **Salvar e conectar**.
4. Para trocar o endereço depois, segure o dedo na tela.

O celular e a placa precisam estar na mesma rede.

## Como o app sabe que o carro conectou

O app lê a saída do motor. Quando uma linha bate com `bridge.connected_pattern`
(padrão: `carplay ... started`, `session up`, `link up`), o estado vira **Sessão ativa**.
Ajuste o padrão para o texto que o seu motor imprime.

## Sem fio (Bluetooth)

Troque em Ajustes o transporte para **Bluetooth + Wi-Fi**. O app exporta
`CARPLAY_TRANSPORT=wireless` para o motor. O link sem fio depende do motor e do
adaptador Bluetooth da placa. Teste o cabo primeiro.

## YouTube

A busca usa a YouTube Data API v3. Crie uma chave no Google Cloud Console e salve
em **Ajustes**. Sem chave, o app mostra só os atalhos salvos (`youtube.favorites`).

## Espelhamento

O app abre a página de um servidor local de tela, o **ws-scrcpy**:

```bash
npx ws-scrcpy                       # escuta em http://127.0.0.1:8000
adb connect 192.168.1.x:5555        # celular com depuração USB sem fio
```

Ajuste o endereço em Ajustes. Para iniciar junto, ponha os comandos em
`mirror.start_command` e `mirror.stop_command` no `config.json`.

## Segurança

Vídeo em movimento é infração de trânsito. Use YouTube com o carro parado ou para os
passageiros. O app não tem trava de movimento: a responsabilidade é do motorista.

## Estado do teste

O servidor, a interface e as rotas foram executados em modo simulado. O link CarPlay
real **não foi testado**: não há placa nem central HB20 aqui. O primeiro teste no carro
é seu, e a aba Diagnóstico mostra onde o motor parou.
