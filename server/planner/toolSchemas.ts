import type { ToolName } from '../../shared/agent.js'

type FunctionToolSchema = {
  type: 'function'
  function: {
    name: ToolName | 'submit_final_answer'
    description: string
    parameters: Record<string, unknown>
  }
}

const toolSchemaMap: Record<ToolName | 'submit_final_answer', FunctionToolSchema> = {
  // ---------- Retrieval tools ----------
  searchVehicles: {
    type: "function",
    function: {
      name: "searchVehicles",
      description:
        "Search Hyundai vehicles by structured, filterable attributes supported by the current catalog: " +
        "body style, fuel type, max price, safety or SmartSense feature presence, and explicit vehicle ids. Use this first for concrete constraints, " +
        "then optionally call searchKnowledge to rank within that candidate set.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          body_style: {
            type: "string",
            enum: ["SUVs", "Hybrid and EV", "Sedans", "Performance", "Future Vehicles"],
          },
          price_max: { type: "number" },
          fuel: {
            type: "string",
            enum: ["Gas", "Hybrid", "Electric"],
          },
          feature_query: {
            type: "string",
            description: "Safety or SmartSense feature to match against the catalog, for example Blind-Spot View Monitor.",
          },
          seats_min: { type: "integer", description: "Minimum seats, e.g. 7 for \"7 seater\" or \"three rows\"." },
          seats_max: { type: "integer", description: "Maximum seats, e.g. 5 for \"only 5 seats\" or \"up to 5 seats\"." },
          drivetrain: { type: "string", enum: ["AWD", "FWD", "RWD"], description: "Drivetrain that must be available, e.g. AWD." },
          ids: {
            type: "array",
            items: { type: "string" },
          },
          limit: { type: "number" },
        },
      },
    },
  },
  searchKnowledge: {
    type: "function",
    function: {
      name: "searchKnowledge",
      description:
        "Search subjective or descriptive Hyundai vehicle knowledge. When candidate_vehicle_ids are provided, " +
        "rank only within that SQL-constrained candidate set.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", description: "The subjective/descriptive query text." },
          candidate_vehicle_ids: {
            type: "array",
            items: { type: "string" },
            description: "Optional. Vehicle IDs from a prior searchVehicles call.",
          },
          limit: { type: "number" },
        },
        required: ["query"],
      },
    },
  },
  searchOffers: {
    type: "function",
    function: {
      name: "searchOffers",
      description:
        "Look up current Hyundai offers (lease, APR financing, cash savings, special programs) from the offers database. " +
        "Use for any question about deals, incentives, lease payments, APR or discounts. Results are the only source of offer " +
        "numbers: never state an offer amount, rate or date that is not in the results. Then show the result on the site: " +
        "navigate to /vehicles/<id> for one vehicle, or update_vehicle_filters with the returned vehicle_ids.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          vehicle_ids: { type: "array", items: { type: "string" }, description: "Optional. Limit to these vehicles." },
          body_style: {
            type: "string",
            enum: ["SUVs", "Hybrid and EV", "Sedans", "Performance"],
          },
          offer_type: { type: "string", enum: ["lease", "finance", "cash", "special_program"] },
          apr_max: { type: "number", description: "Optional. Only finance offers at or below this APR, e.g. 0 for \"0% APR\"." },
          term_months: { type: "number", description: "Optional. Only offers with this term, e.g. 60 for \"for 60 months\"." },
          monthly_payment_max: { type: "number", description: "Optional. Only lease offers at or below this monthly payment." },
          rank: {
            type: "string",
            enum: ["max_savings", "lowest_payment", "lowest_apr"],
            description: "Optional. Set when the user asks for the biggest savings, cheapest lease or lowest APR; results come best-first.",
          },
          limit: { type: "number" },
        },
      },
    },
  },
  navigate: {
    type: "function",
    function: {
      name: "navigate",
      description: "Navigate the website to a different page/route.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
        additionalProperties: false,
      },
    },
  },
  update_vehicle_filters: {
    type: "function",
    function: {
      name: "update_vehicle_filters",
      description:
        "Apply or refine filters on the current vehicle grid. Merge with active filters unless the user clearly reset context.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          filters: {
            type: "object",
            additionalProperties: false,
            properties: {
              body_style: {
                type: "string",
                enum: ["SUVs", "Hybrid and EV", "Sedans", "Performance", "Future Vehicles"],
              },
              price_max: { type: "number" },
              fuel: { type: "string", enum: ["Gas", "Hybrid", "Electric"] },
              feature_query: { type: "string" },
              seats_min: { type: "integer" },
              seats_max: { type: "integer" },
              drivetrain: { type: "string", enum: ["AWD", "FWD", "RWD"] },
              ids: { type: "array", items: { type: "string" } },
            },
          },
          highlight_vehicle_id: {
            type: "string",
            description: "Optional. Highlight a recommended vehicle within the filtered result set.",
          },
        },
        required: ["filters"],
      },
    },
  },
  compare_vehicles: {
    type: "function",
    function: {
      name: "compare_vehicles",
      description: "Open the comparison view with the given vehicles.",
      parameters: {
        type: "object",
        properties: {
          vehicle_ids: { type: "array", items: { type: "string" }, minItems: 2 },
        },
        required: ["vehicle_ids"],
        additionalProperties: false,
      },
    },
  },
  open_modal: {
    type: "function",
    function: {
      name: "open_modal",
      description: "Open a named modal.",
      parameters: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  sort_vehicles: {
    type: "function",
    function: {
      name: "sort_vehicles",
      description: "Sort the currently visible vehicle grid.",
      parameters: {
        type: "object",
        properties: {
          option: { type: "string", enum: ["featured", "price-asc", "price-desc", "name"] },
        },
        required: ["option"],
        additionalProperties: false,
      },
    },
  },
  highlight_vehicle: {
    type: "function",
    function: {
      name: "highlight_vehicle",
      description: "Highlight/scroll to a specific vehicle already visible in the current grid.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  search_vehicle: {
    type: "function",
    function: {
      name: "search_vehicle",
      description: "Trigger a client-side vehicle search action in the grid.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  clear_filters: {
    type: "function",
    function: {
      name: "clear_filters",
      description: "Clear all active filters on the current vehicle grid.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  scroll_to_component: {
    type: "function",
    function: {
      name: "scroll_to_component",
      description: "Scroll to a visible component.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  submit_final_answer: {
    type: 'function',
    function: {
      name: 'submit_final_answer',
      description: 'Return the final intent and short natural-language response after tool use.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          intent: {
            type: 'object',
            additionalProperties: true,
            properties: {
              type: { type: 'string' },
              filters: { type: 'object', additionalProperties: true },
              vehicle_ids: { type: 'array', items: { type: 'string' } },
              query: { type: 'string' },
              route: { type: 'string' },
            },
            required: ['type'],
          },
          response: { type: 'string' },
          suggestions: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            maxItems: 5,
          },
        },
        required: ['intent', 'response', 'suggestions'],
      },
    },
  },
}

export const getPlannerToolSchemas = (availableActions: ToolName[]) => {
  const selectedTools: FunctionToolSchema[] = [toolSchemaMap.searchVehicles, toolSchemaMap.searchKnowledge, toolSchemaMap.searchOffers]

  for (const action of availableActions) {
    const schema = toolSchemaMap[action]
    if (schema) {
      selectedTools.push(schema)
    }
  }

  selectedTools.push(toolSchemaMap.submit_final_answer)

  return selectedTools
}
