/* Generated from @servicenow/sdk-core and sdk-api by mcp/sdk/review-schema.mjs
MIT License

Copyright (c) 2024 ServiceNow Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
globalThis.flokyReviewSchema={
  "version": "4.15.0",
  "logic": {
    "IF": "af4e1945c3e232002841b63b12d3ae3e",
    "ELSE": "1f781bf3c32232002841b63b12d3aee6",
    "ELSEIF": "666e5545c3e232002841b63b12d3ae99",
    "WAIT_FOR_A_DURATION": "fdb2541473031300b61e66476bf6a70e",
    "EXITLOOP": "7444b31c37063110ac85cdd734924bff",
    "ENDFLOW": "d176605ea76103004f27b0d2187901c7",
    "SKIP_ITERATION": "48de1b5837063110ac85cdd734924b15",
    "FOR_EACH": "098e1dc5c3e232002841b63b12d3ae33",
    "TRY_CATCH": "07223332de022010ec58424b73829721",
    "DO_IN_PARALLEL": "5d31e5dedfe50300b61ecae83df26326",
    "SET_FLOW_VARIABLES": "4f787d1e0f9b0010ecf0cc52ff767ea0",
    "APPEND_TO_FLOW_VARIABLES": "4784e82683031210d266f953d22bc0fd",
    "ASSIGN_SUBFLOW_OUTPUTS": "df4e1945c3e232002841b63b12d3ae3e",
    "DO_THE_FOLLOWING_UNTIL": "eaeb040687210300e6c2c88fc0e3ec89"
  },
  "effects": {
    "f8f2e9920b10030085c083eb37673abd": "approval",
    "2de05916c31332002841b63b12d3aee1": "create",
    "5bc1bcc6531003003bf1d9109ec587d4": "log",
    "9d09f99587003300663ca1bb36cb0ba3": "lookup",
    "43400a1587003300663ca1bb36cb0b4b": "lookup",
    "c1806bf4a70323008299b39f087901cb": "mail",
    "f9d01dd2c31332002841b63b12d3aea1": "update"
  },
  "actions": {
    "fd4a0fb70f003300ecf0cc52ff767e2a": {},
    "f8f2e9920b10030085c083eb37673abd": {
      "approval_state": {
        "type": "choice",
        "choices": [
          "not requested",
          "rejected",
          "approved",
          "not_required",
          "requested",
          "cancelled",
          "skipped"
        ]
      }
    },
    "7b95a4c0a73133008299b39f087901b4": {},
    "30fe6cdb0f973300dfd3694e68767e5a": {},
    "af51fd0e73141300612c273ffff6a785": {
      "Catalog Task": {
        "type": "documentid"
      }
    },
    "ab575ae253b3230034c6ddeeff7b12f1": {
      "status": {
        "type": "choice",
        "choices": [
          "created",
          "updated",
          "error"
        ]
      },
      "record": {
        "type": "documentid"
      },
      "error_message": {
        "type": "string"
      },
      "table_name": {
        "type": "tablename"
      }
    },
    "2de05916c31332002841b63b12d3aee1": {
      "table_name": {
        "type": "tablename"
      },
      "record": {
        "type": "documentid"
      }
    },
    "2b3a6335531003003bf1d9109ec58759": {
      "Table": {
        "type": "tablename"
      },
      "Record": {
        "type": "documentid"
      }
    },
    "bdc2a0170f973300dfd3694e68767e47": {},
    "c3e09916c31332002841b63b12d3aedf": {},
    "80a30edeff30311077a95dac793bf19b": {},
    "082e70db0f4273003788001ea8767e02": {
      "parameter": {
        "type": "records"
      },
      "parameter1": {
        "type": "integer"
      }
    },
    "330ba3abc31013002841b63b12d3aee8": {},
    "a8cfa3efa70223008299b39f0879018b": {
      "header_value": {
        "type": "string"
      }
    },
    "a159d7820f13101051218e8ebc767eea": {
      "latest_response_text": {
        "type": "string"
      }
    },
    "5bc1bcc6531003003bf1d9109ec587d4": {},
    "2dbeaf29c7322300f4eba1425a976340": {
      "email_attachments": {
        "type": "records"
      }
    },
    "9d09f99587003300663ca1bb36cb0ba3": {
      "Table": {
        "type": "tablename"
      },
      "status": {
        "type": "choice",
        "choices": [
          "0",
          "1"
        ]
      },
      "Record": {
        "type": "documentid"
      },
      "error_message": {
        "type": "string"
      }
    },
    "43400a1587003300663ca1bb36cb0b4b": {
      "Table": {
        "type": "tablename"
      },
      "Count": {
        "type": "integer"
      },
      "Records": {
        "type": "records"
      }
    },
    "6ecdee36935023005e69925cf67ffb47": {
      "parameter1": {
        "type": "string"
      },
      "parameter": {
        "type": "string"
      }
    },
    "7159823353cc10103a33ddeeff7b1216": {},
    "bd8fcd48a73133008299b39f087901fc": {},
    "87a397837333001098e194596bf6a7bc": {
      "error_message": {
        "type": "string"
      },
      "record": {
        "type": "documentid"
      },
      "table": {
        "type": "tablename"
      },
      "status": {
        "type": "choice",
        "choices": [
          "0",
          "1"
        ]
      }
    },
    "c1806bf4a70323008299b39f087901cb": {
      "email": {
        "type": "reference"
      }
    },
    "0d8dd9f10f11101051218e8ebc767e27": {},
    "027499be7333001099792f163cf6a7a7": {
      "email": {
        "type": "reference"
      }
    },
    "a1a50c4573873300d70877186bf6a762": {
      "scheduled_end_date_time": {
        "type": "datetime"
      },
      "status": {
        "type": "choice",
        "choices": [
          "skipped",
          "repair",
          "completed",
          "paused",
          "cancelled"
        ]
      },
      "total_duration": {
        "type": "duration"
      }
    },
    "c7a04c607312001098e194596bf6a72a": {
      "error_message": {
        "type": "string"
      },
      "requested_item": {
        "type": "documentid"
      },
      "status": {
        "type": "choice",
        "choices": [
          "0",
          "1",
          "2"
        ]
      }
    },
    "9daf2a72c75100105312134c95c26073": {
      "count": {
        "type": "integer"
      },
      "message": {
        "type": "string"
      },
      "status": {
        "type": "choice",
        "choices": [
          "0",
          "1"
        ]
      }
    },
    "f9d01dd2c31332002841b63b12d3aea1": {
      "table_name": {
        "type": "tablename"
      },
      "record": {
        "type": "documentid"
      }
    },
    "89ce8a4187120010663ca1bb36cb0be3": {
      "state": {
        "type": "choice",
        "choices": [
          "0",
          "1"
        ]
      }
    },
    "8e38de067f0312108e688c90ac866501": {
      "state": {
        "type": "choice",
        "choices": [
          "0",
          "1"
        ]
      },
      "email_reply": {
        "type": "reference"
      }
    },
    "605d0ab8931012105cd18166448918db": {
      "payload": {
        "type": "string"
      }
    }
  }
};
