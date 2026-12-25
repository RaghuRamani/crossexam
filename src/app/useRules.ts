import type { Rule, RuleInput, Severity } from "../../shared/types";
import { api, newId } from "../lib/api";
import { useAgent } from "../lib/suite";

const NOW: Record<Severity, string> = { blocker: "a blocker", serious: "serious", polish: "polish" };

/** Every way to change the red flags. Each one saves at once and can be undone. */
export function useRules() {
  const { agent, rules, change } = useAgent();
  const path = `/agents/${agent.id}/rules`;
  const saveOrder = (list: Rule[]) => api("PUT", `${path}/order`, list.map(({ id, severity }) => ({ id, severity })));
  return {
    add: (rule: RuleInput, message = `"${rule.title}" added`) => {
      const made: Rule = { ...rule, id: newId("rul"), agentId: agent.id, position: rules.length };
      return change(message, (d) => ({ ...d, rules: [...d.rules, made] }), () => api("POST", path, made), () => api("DELETE", `${path}/${made.id}`));
    },
    edit: (rule: Rule, next: RuleInput, message = "Saved") => change(
      message,
      (d) => ({ ...d, rules: d.rules.map((r) => (r.id === rule.id ? { ...rule, ...next } : r)) }),
      () => api("PUT", `${path}/${rule.id}`, next),
      () => api("PUT", `${path}/${rule.id}`, rule),
    ),
    remove: (rule: Rule, message = `"${rule.title}" removed`) => change(
      message,
      (d) => ({ ...d, rules: d.rules.filter((r) => r.id !== rule.id) }),
      () => api("DELETE", `${path}/${rule.id}`),
      // It comes back under the same id, so past chats still point at it, and in the same place.
      async () => { await api("POST", path, rule); await saveOrder(rules); },
    ),
    reorder: (rule: Rule, severity: Severity, next: Rule[]) => change(
      rule.severity === severity ? `"${rule.title}" moved` : `"${rule.title}" is now ${NOW[severity]}`,
      (d) => ({ ...d, rules: next }),
      () => saveOrder(next),
      () => saveOrder(rules),
    ),
  };
}
