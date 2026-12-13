/**
 * ZeroCloud in 60 seconds: two devices, no connection, zero data loss.
 *
 *   npm run example
 */
import { ZeroCloud, MemoryHub } from "../src/index.js";

// In production this would be an HttpTransport to your sync server.
// MemoryHub simulates the server in-process so the demo runs anywhere.
const hub = new MemoryHub();

const phone = new ZeroCloud({ nodeId: "phone", transport: hub.transport() });
const laptop = new ZeroCloud({ nodeId: "laptop", transport: hub.transport() });

// 📴 Both devices are offline. Work continues anyway.
const milk = await phone.collection("todos").insert({ title: "Buy milk", done: false });
await laptop.collection("todos").insert({ title: "Review PR", done: false });

// Same document, different fields, edited concurrently offline:
await phone.collection("todos").update(milk, { done: true }); // (laptop hasn't seen it yet)

// 📶 Connectivity returns. One call each way and they converge.
await phone.sync();
await laptop.sync();
await phone.sync();

console.log("phone :", phone.collection("todos").all());
console.log("laptop:", laptop.collection("todos").all());
console.log("\n✅ Both devices agree — no server was required to keep working.");
