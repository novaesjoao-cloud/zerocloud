<p align="center">
  <img src="assets/banner.svg" alt="ZeroCloud — aplicações independentes da nuvem" width="100%">
</p>

<p align="center">
  <strong>Seu servidor caiu. Seu app nem percebeu.</strong><br>
  O ZeroCloud é um framework local-first para desenvolver aplicações que
  continuam funcionando quando a rede — ou o backend inteiro — fica
  indisponível. As operações são armazenadas no dispositivo,
  sincronizadas quando a conexão retorna e os conflitos entre
  dispositivos se resolvem sozinhos.
</p>

<p align="center"><a href="README.md">Read in English</a></p>

---

## Por que ZeroCloud?

Local-first é a arquitetura certa com uma curva de adoção dolorosa.
Bibliotecas CRDT exigem estudar teoria de merge; serviços de sync
exigem alugar a nuvem deles. A aposta do ZeroCloud é outra: **simplificar
a adoção de arquiteturas local-first para pequenos desenvolvedores**.

- 📴 **Offline por padrão** — leitura e escrita nunca tocam a rede
- 🔄 **Sync ao reconectar** — push/pull com cursor, retry e backoff
- 🧩 **Conflito resolvido por campo** — edições simultâneas se fundem, não se apagam
- 💾 **Storage plugável** — memória, `localStorage`, arquivo JSON ou seu adapter
- 🖥️ **Servidor sem dependências** — um arquivo, namespaces isolados, hook de auth
- 🪶 **Zero dependências** — núcleo pequeno o bastante pra ler numa tarde

## Começando

```bash
npm install zerocloud
```

```js
import { ZeroCloud, HttpTransport, LocalStorageAdapter } from "zerocloud";

const db = new ZeroCloud({
  storage: new LocalStorageAdapter(),
  transport: new HttpTransport("https://sync.seuapp.com", {
    namespace: usuarioAtual.id,
    token: tokenDaSessao,
  }),
});

const tarefas = db.collection("tarefas");

// Funciona offline. Funciona online. Mesmo código.
const id = await tarefas.insert({ titulo: "Comprar leite", feita: false });
await tarefas.update(id, { feita: true });
console.log(tarefas.all());

// Quando a conexão voltar:
await db.syncWithRetry();
```

Demo com dois dispositivos (sem servidor):

```bash
git clone https://github.com/novaesjoao-cloud/zerocloud.git
cd zerocloud && npm run example
```

## Seu servidor de sync, em um arquivo

O servidor é propositalmente burro: guarda operações e devolve quando
pedem. Toda a resolução de conflitos acontece no cliente, de forma
determinística — então o servidor é trivial de hospedar, auditar ou
substituir.

```js
import { createSyncServer } from "zerocloud/server";

createSyncServer({
  authorize: (req, namespace) => verificarSessao(req, namespace),
}).listen(8787);
```

Sem conta com a gente. Sem lock-in. Se o ZeroCloud sumisse amanhã, seus
dados são um log de operações em JSON nos dispositivos dos usuários e no
seu servidor.

## Como funciona

1. **Toda mutação é uma operação** — imutável, com timestamp de
   [Hybrid Logical Clock](docs/ARCHITECTURE.md), gravada num log local.
2. **Merge por campo (last-writer-wins).** Dois dispositivos editando
   campos diferentes do mesmo documento offline mantêm as duas edições.
   Mesmo campo? Vence o maior timestamp — igual em toda réplica, sem
   coordenação.
3. **Delete é tombstone.** Edição posterior ressuscita; anterior, não.
   Operações são idempotentes e independentes de ordem: sync pode
   tentar de novo pra sempre, com segurança.

Detalhes: [Arquitetura](docs/ARCHITECTURE.md) ·
[Protocolo de sync](docs/PROTOCOL.md) (em inglês)

## Licença

[MIT](LICENSE) © João Novaes
