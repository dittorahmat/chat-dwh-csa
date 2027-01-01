/**
 * Minimal zero-dependency PocketFlow-Typescript core.
 * Adapted from The-Pocket/PocketFlow-Typescript for Bun & Cloudflare Workers.
 */

export type FlowAction = string | undefined;

export abstract class BaseNode<
  TShared extends Record<string, unknown> = Record<string, unknown>,
  TParams extends Record<string, unknown> = Record<string, unknown>,
  TPrep = unknown,
  TExec = unknown,
> {
  params: TParams = {} as TParams;
  successors: Map<string, BaseNode<TShared, any, any, any>> = new Map();

  setParams(params: TParams): void {
    this.params = params;
  }

  next<T extends BaseNode<TShared, any, any, any>>(
    node: T,
    action: string = "default",
  ): T {
    this.successors.set(action, node);
    return node;
  }

  async prep(_shared: TShared): Promise<TPrep> {
    return undefined as TPrep;
  }

  async exec(_prepRes: TPrep): Promise<TExec> {
    return undefined as TExec;
  }

  async post(
    _shared: TShared,
    _prepRes: TPrep,
    _execRes: TExec,
  ): Promise<FlowAction> {
    return undefined;
  }

  async _exec(prepRes: TPrep): Promise<TExec> {
    return this.exec(prepRes);
  }

  async _run(shared: TShared): Promise<FlowAction> {
    const prepRes = await this.prep(shared);
    const execRes = await this._exec(prepRes);
    return this.post(shared, prepRes, execRes);
  }

  async run(shared: TShared): Promise<FlowAction> {
    return this._run(shared);
  }
}

export class Node<
  TShared extends Record<string, unknown> = Record<string, unknown>,
  TParams extends Record<string, unknown> = Record<string, unknown>,
  TPrep = unknown,
  TExec = unknown,
> extends BaseNode<TShared, TParams, TPrep, TExec> {
  maxRetries: number;
  waitMs: number;
  curRetry = 0;

  constructor(maxRetries = 1, waitMs = 0) {
    super();
    this.maxRetries = Math.max(1, maxRetries);
    this.waitMs = waitMs;
  }

  async execFallback(_prepRes: TPrep, exc: unknown): Promise<TExec> {
    throw exc;
  }

  override async _exec(prepRes: TPrep): Promise<TExec> {
    for (let i = 0; i < this.maxRetries; i++) {
      this.curRetry = i;
      try {
        return await this.exec(prepRes);
      } catch (err) {
        if (i === this.maxRetries - 1) {
          return this.execFallback(prepRes, err);
        }
        if (this.waitMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.waitMs));
        }
      }
    }
    throw new Error("Unreachable: Node._exec exhausted retries");
  }
}

export class Flow<
  TShared extends Record<string, unknown> = Record<string, unknown>,
> extends BaseNode<TShared> {
  startNode: BaseNode<TShared, any, any, any>;

  constructor(startNode: BaseNode<TShared, any, any, any>) {
    super();
    this.startNode = startNode;
  }

  getNextNode(
    curr: BaseNode<TShared, any, any, any>,
    action: FlowAction,
  ): BaseNode<TShared, any, any, any> | undefined {
    const key = action ?? "default";
    return curr.successors.get(key);
  }

  async _orch(
    shared: TShared,
    params?: Record<string, unknown>,
  ): Promise<FlowAction> {
    let curr: BaseNode<TShared, any, any, any> | undefined = this.startNode;
    const p = params ?? { ...this.params };
    let lastAction: FlowAction = undefined;

    while (curr) {
      curr.setParams(p);
      lastAction = await curr._run(shared);
      curr = this.getNextNode(curr, lastAction);
    }
    return lastAction;
  }

  override async _run(shared: TShared): Promise<FlowAction> {
    const prepRes = await this.prep(shared);
    const orchardRes = await this._orch(shared);
    return this.post(shared, prepRes, orchardRes);
  }
}
