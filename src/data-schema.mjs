// Derived from the existing Agent Data Check OpenAPI; transport limits are smaller.
export const dataSchemas = {
  "QualitySchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "required": {
        "type": "array",
        "uniqueItems": true,
        "maxItems": 64,
        "items": {
          "type": "string",
          "minLength": 1
        }
      },
      "columns": {
        "type": "object",
        "maxProperties": 64,
        "additionalProperties": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "string",
                "number",
                "integer",
                "boolean",
                "date"
              ]
            },
            "min": {
              "type": "number"
            },
            "max": {
              "type": "number"
            },
            "nullable": {
              "type": "boolean"
            },
            "enum": {
              "type": "array",
              "minItems": 1,
              "maxItems": 100,
              "items": {
                "type": [
                  "string",
                  "number",
                  "boolean",
                  "null"
                ]
              }
            }
          }
        }
      },
      "allowExtraColumns": {
        "type": "boolean"
      },
      "uniqueBy": {
        "type": "array",
        "uniqueItems": true,
        "maxItems": 64,
        "items": {
          "type": "string",
          "minLength": 1
        }
      }
    }
  },
  "Report": {
    "type": "object",
    "required": [
      "reportVersion",
      "outcome",
      "summary",
      "columns",
      "issues",
      "fingerprint",
      "methodology"
    ],
    "properties": {
      "reportVersion": {
        "const": "1.0"
      },
      "outcome": {
        "enum": [
          "pass",
          "review",
          "fail"
        ]
      },
      "summary": {
        "type": "object"
      },
      "columns": {
        "type": "array",
        "items": {
          "type": "object"
        }
      },
      "issues": {
        "type": "array",
        "maxItems": 150,
        "items": {
          "type": "object",
          "properties": {
            "code": {
              "type": "string"
            },
            "severity": {
              "enum": [
                "error",
                "warning"
              ]
            },
            "row": {
              "type": [
                "integer",
                "null"
              ]
            },
            "column": {
              "type": "string"
            },
            "location": {
              "type": "object"
            },
            "message": {
              "type": "string"
            },
            "relatedRow": {
              "type": "integer"
            }
          }
        }
      },
      "fingerprint": {
        "type": "object"
      },
      "methodology": {
        "type": "object"
      },
      "requestId": {
        "type": "string"
      }
    }
  },
  "Error": {
    "type": "object",
    "required": [
      "error",
      "requestId"
    ],
    "properties": {
      "error": {
        "type": "object",
        "required": [
          "code",
          "message"
        ],
        "properties": {
          "code": {
            "type": "string"
          },
          "message": {
            "type": "string"
          }
        }
      },
      "requestId": {
        "type": "string"
      }
    }
  }
};
