---
title: "math/2-2"
created: 2026-12-05T15:25:00.092Z
updated: 2026-12-05T15:26:01.672Z
schema: 1
tags: ["math", "verified"]
---
## Request

2+2

## Verified result

{
  "all_verified": true,
  "results": [
    {
      "command": "evaluate 2+2",
      "status": "VERIFIED",
      "certificate": "73a2b17bd9d0afb24e9f99b5d00ef8f031e99b1131c040a23a9b26e038804fc6",
      "value": "4",
      "caveats": [],
      "confirmations": [
        "method:sympy-exact",
        "method:rational-arithmetic",
        "method:mpmath-60-digits"
      ]
    }
  ]
}
