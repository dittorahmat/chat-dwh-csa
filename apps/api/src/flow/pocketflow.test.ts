import { describe, expect, test } from "bun:test";
import { Flow, Node } from "./pocketflow";

interface TestShared extends Record<string, unknown> {
  log: string[];
  value: number;
  attempts?: number;
}

class AddNode extends Node<TestShared> {
  constructor(private readonly delta: number, private readonly label: string) {
    super();
  }
  override async prep(shared: TestShared) {
    shared.log.push(`prep:${this.label}`);
    return shared.value;
  }
  override async exec(current: number) {
    return current + this.delta;
  }
  override async post(shared: TestShared, _prep: number, execRes: number) {
    shared.value = execRes;
    shared.log.push(`post:${this.label}=${execRes}`);
    return "default";
  }
}

class BranchNode extends Node<TestShared> {
  override async post(shared: TestShared) {
    return shared.value >= 10 ? "high" : "low";
  }
}

class LoopRetryNode extends Node<TestShared> {
  override async exec() {
    return undefined;
  }
  override async post(shared: TestShared) {
    shared.attempts = (shared.attempts ?? 0) + 1;
    return shared.attempts < 3 ? "retry" : "done";
  }
}

class FailingNode extends Node<TestShared> {
  override async exec() {
    throw new Error("boom");
  }
}

describe("PocketFlow core", () => {
  test("executes linear flow in order with shared state", async () => {
    const a = new AddNode(2, "a");
    const b = new AddNode(3, "b");
    a.next(b);

    const shared: TestShared = { log: [], value: 1 };
    const flow = new Flow<TestShared>(a);
    await flow.run(shared);

    expect(shared.value).toBe(6);
    expect(shared.log).toEqual(["prep:a", "post:a=3", "prep:b", "post:b=6"]);
  });

  test("supports conditional branching via action strings", async () => {
    const branch = new BranchNode();
    const highNode = new AddNode(100, "high");
    const lowNode = new AddNode(1, "low");
    branch.next(highNode, "high");
    branch.next(lowNode, "low");

    const sharedHigh: TestShared = { log: [], value: 10 };
    await new Flow<TestShared>(branch).run(sharedHigh);
    expect(sharedHigh.value).toBe(110);

    const sharedLow: TestShared = { log: [], value: 5 };
    await new Flow<TestShared>(branch).run(sharedLow);
    expect(sharedLow.value).toBe(6);
  });

  test("supports cyclic retry branching", async () => {
    const loop = new LoopRetryNode();
    const finish = new AddNode(1, "finish");
    loop.next(loop, "retry");
    loop.next(finish, "done");

    const shared: TestShared = { log: [], value: 0, attempts: 0 };
    await new Flow<TestShared>(loop).run(shared);

    expect(shared.attempts).toBe(3);
    expect(shared.value).toBe(1);
  });

  test("propagates errors from failing nodes", async () => {
    const flow = new Flow<TestShared>(new FailingNode());
    await expect(flow.run({ log: [], value: 0 })).rejects.toThrow("boom");
  });
});
