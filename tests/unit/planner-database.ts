import { randomUUID } from "node:crypto";
import type { PlannerEvent } from "@/lib/planner";

type Row = PlannerEvent & { owner_id: string };
type Failure = { code: string };
type Request = { table: string; method: string; filters: Record<string, unknown> };

/**
 * An in-memory planner that answers the few Data API calls the application
 * makes, for several accounts, and records every request. Like the database, it
 * writes a series completely or not at all and compares revisions.
 */
export class PlannerDatabase {
  rows: Row[] = [];
  requests: Request[] = [];
  /** Runs once before the next write, as a change from another device would. */
  beforeWrite: (() => void) | null = null;
  /** Makes the next write fail with this code. */
  failWrite: string | null = null;

  add(owner: string, event: Partial<PlannerEvent>) {
    const row: Row = {
      id: randomUUID(),
      owner_id: owner,
      kind: "class",
      title: "Fictional event",
      description: null,
      subject_id: null,
      starts_at: "2027-01-11T01:00:00.000Z",
      ends_at: "2027-01-11T03:00:00.000Z",
      revision: 1,
      series_id: null,
      series_index: null,
      series_starts_at: null,
      series_ends_at: null,
      ...event,
    };
    this.rows.push(row);
    return row;
  }
  /** Weekly events from Monday, January 11, 2027, 9 to 11 AM in Kuala Lumpur. */
  addSeries(owner: string, count: number, series_id: string = randomUUID()) {
    return Array.from({ length: count }, (_, week) => {
      const at = (hour: number) =>
        new Date(Date.UTC(2027, 0, 11 + week * 7, hour)).toISOString();
      return this.add(owner, {
        title: "Fictional lecture",
        starts_at: at(1),
        ends_at: at(3),
        series_id,
        series_index: week + 1,
        series_starts_at: at(1),
        series_ends_at: at(3),
      });
    });
  }
  get writes() {
    return this.requests.filter(({ method }) => method !== "select");
  }

  private write<Result>(run: () => Result): Result | Failure {
    this.beforeWrite?.();
    this.beforeWrite = null;
    const code = this.failWrite;
    this.failWrite = null;
    return code ? { code } : run();
  }

  /** The application's client, signed in as one student. */
  signedIn(owner: string) {
    const own = () => this.rows.filter((row) => row.owner_id === owner);
    const change = (row: Row, values: Partial<Row>) => {
      Object.assign(row, values);
      row.revision += 1;
    };
    const from = (table: string) => {
      const filters: Record<string, unknown> = {};
      const tests: ((row: Row) => boolean)[] = [];
      let method = "select";
      let values: Partial<Row> = {};
      let limit = Infinity;
      let columns = "";
      const time = (value: unknown) => Date.parse(String(value));
      const filter =
        (name: string, test: (actual: unknown, given: unknown) => boolean) =>
        (column: string, given: unknown) => {
          filters[`${column}.${name}`] = given;
          tests.push((row) => test(row[column as keyof Row], given));
          return builder;
        };
      const order = (compare: (a: number | string, b: number | string) => boolean) =>
        filter("compare", (actual, given) =>
          Number.isNaN(time(given)) || !String(given).includes("T")
            ? compare(String(actual), String(given))
            : compare(time(actual), time(given)),
        );
      const run = () => {
        this.requests.push({ table, method, filters });
        const matches = () =>
          own()
            .filter((row) => tests.every((test) => test(row)))
            .sort((a, b) => a.id.localeCompare(b.id))
            .slice(0, limit);
        if (method === "select")
          return { data: matches().map((row) => ({ ...row })), error: null };
        const result = this.write(() => {
          if (method === "insert") {
            this.add(owner, values);
            return [];
          }
          const found = matches();
          if (method === "delete")
            this.rows = this.rows.filter((row) => !found.includes(row));
          else for (const row of found) change(row, values);
          return found.map((row) => ({ ...row }));
        });
        return "code" in result
          ? { data: null, error: result }
          : { data: columns || method === "insert" ? result : null, error: null };
      };
      const mutate = (name: string) => (given?: Partial<Row>) => {
        method = name;
        values = given ?? {};
        return builder;
      };
      const builder = {
        select: (list: string) => {
          columns = list;
          return builder;
        },
        insert: mutate("insert"),
        update: mutate("update"),
        delete: mutate("delete"),
        eq: filter("eq", (actual, given) => actual === given),
        in: filter("in", (actual, given) => (given as unknown[]).includes(actual)),
        gt: order((a, b) => a > b),
        gte: order((a, b) => a >= b),
        lt: order((a, b) => a < b),
        order: () => builder,
        retry: () => builder,
        limit: (count: number) => {
          limit = count;
          return builder;
        },
        maybeSingle: () => {
          const { data, error } = run();
          return Promise.resolve({ data: data?.[0] ?? null, error });
        },
        then: (...handlers: Parameters<Promise<ReturnType<typeof run>>["then"]>) =>
          Promise.resolve(run()).then(...handlers),
      };
      return builder;
    };

    type Item = Partial<Row> & { id: string; revision: number };
    /** The series functions: every row at its expected revision, or none. */
    const matched = (series: string, items: Item[]) => {
      const found = items.map((item) =>
        own().find(
          (row) =>
            row.series_id === series &&
            row.id === item.id &&
            row.revision === item.revision,
        ),
      );
      return found.every((row) => row !== undefined) ? found : null;
    };
    const functions: Record<string, (body: Record<string, unknown>) => number | Failure> =
      {
        create_planner_series: (body) => {
          const id = body.new_series_id as string;
          const list = body.occurrences as Partial<Row>[];
          if (list.length < 2 || list.length > 26) return { code: "22023" };
          if (own().some((row) => row.series_id === id)) return { code: "23505" };
          list.forEach((item, position) =>
            this.add(owner, {
              ...item,
              series_id: id,
              series_index: position + 1,
              series_starts_at: item.starts_at,
              series_ends_at: item.ends_at,
            }),
          );
          return list.length;
        },
        update_planner_series: (body) => {
          const items = body.changes as Item[];
          const found = matched(body.target_series_id as string, items);
          if (!found) return { code: "PT409" };
          found.forEach((row, position) => {
            const { id, revision, ...values } = items[position];
            if (id === row.id && revision === row.revision) change(row, values);
          });
          return found.length;
        },
        remove_planner_series: (body) => {
          const items = body.targets as Item[];
          const found = matched(body.target_series_id as string, items);
          if (!found) return { code: "PT409" };
          this.rows = this.rows.filter((row) => !found.includes(row));
          return found.length;
        },
      };
    const rpc = (name: string, body: Record<string, unknown>) => {
      this.requests.push({ table: name, method: "rpc", filters: body });
      const result = this.write(() => functions[name](body));
      return Promise.resolve(
        typeof result === "number"
          ? { data: result, error: null }
          : { data: null, error: result },
      );
    };
    return { client: { from, rpc }, owner };
  }
}
