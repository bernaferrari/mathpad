import * as ss from "simple-statistics";

export class DataFrame {
  data: any[];
  columns: string[];

  constructor(data: any[]) {
    this.data = data;
    this.columns = data.length > 0 ? Object.keys(data[0]) : [];
  }

  get length() {
    return this.data.length;
  }

  head(n: number = 5): DataFrame {
    return new DataFrame(this.data.slice(0, n));
  }

  tail(n: number = 5): DataFrame {
    return new DataFrame(this.data.slice(-n));
  }

  select(cols: string[]): DataFrame {
    return new DataFrame(
      this.data.map((row) => {
        const newRow: any = {};
        cols.forEach((c) => (newRow[c] = row[c]));
        return newRow;
      }),
    );
  }

  filter(predicate: (row: any) => boolean): DataFrame {
    return new DataFrame(this.data.filter(predicate));
  }

  sort(col: string, asc: boolean = true): DataFrame {
    const sorted = [...this.data].sort((a, b) => {
      if (a[col] < b[col]) return asc ? -1 : 1;
      if (a[col] > b[col]) return asc ? 1 : -1;
      return 0;
    });
    return new DataFrame(sorted);
  }

  groupBy(col: string): GroupedDataFrame {
    const groups: Record<string, any[]> = {};
    this.data.forEach((row) => {
      const key = row[col];
      if (!groups[key]) groups[key] = [];
      groups[key].push(row);
    });
    return new GroupedDataFrame(groups);
  }

  // Statistical helpers
  col(name: string): number[] {
    return this.data.map((r) => Number(r[name])).filter((n) => !isNaN(n));
  }

  describe(): any {
    const numericCols = this.columns.filter(
      (c) => typeof this.data[0][c] === "number",
    );
    const stats: any = {};
    for (const c of numericCols) {
      const vals = this.col(c);
      if (vals.length === 0) continue;
      stats[c] = {
        mean: ss.mean(vals),
        median: ss.median(vals),
        min: ss.min(vals),
        max: ss.max(vals),
        std: ss.standardDeviation(vals),
      };
    }
    return stats;
  }

  toString(): string {
    return `DataFrame(${this.length} rows)`;
  }
}

export class GroupedDataFrame {
  groups: Record<string, any[]>;

  constructor(groups: Record<string, any[]>) {
    this.groups = groups;
  }

  agg(aggregations: Record<string, string>): DataFrame {
    const results: any[] = [];
    for (const [groupKey, rows] of Object.entries(this.groups)) {
      const res: any = { group: groupKey }; // 'group' column hardcoded for now
      for (const [col, op] of Object.entries(aggregations)) {
        const vals = rows.map((r) => Number(r[col])).filter((n) => !isNaN(n));
        if (op === "sum") res[`${col}_sum`] = ss.sum(vals);
        else if (op === "mean") res[`${col}_mean`] = ss.mean(vals);
        else if (op === "count") res[`${col}_count`] = rows.length;
        else if (op === "min") res[`${col}_min`] = ss.min(vals);
        else if (op === "max") res[`${col}_max`] = ss.max(vals);
      }
      results.push(res);
    }
    return new DataFrame(results);
  }
}
