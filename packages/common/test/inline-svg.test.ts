import { describe, expect, it } from "vitest"
import { isSafeInlineSvg } from "../src/interchange/test-document.js"

const SAFE = [
  '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><path d="M50 40 L50 76" fill="none" stroke="currentColor" stroke-width="4"/><circle cx="50" cy="30" r="4"/></svg>',
  '<svg viewBox="0 0 100 100"><path d="M34 40 L34 80" fill="none" stroke="currentColor"/><text x="50" y="66" font-size="16" text-anchor="middle" fill="currentColor">M</text></svg>',
  "<svg viewBox='0 0 10 10'><circle cx=5 cy=5 r=4 fill=currentColor /></svg>",
  "<svg></svg>",
  '<SVG VIEWBOX="0 0 1 1"><G><RECT WIDTH="1" HEIGHT="1"/></G></SVG>',
  '<svg>\n  <g\n    fill="none"\n  >\n    <text>a &lt; b &amp; c</text>\n  </g >\n</svg >',
  '<svg><text x="1">5 > 3</text></svg>',
] as const

const HOSTILE = [
  ["a script element", "<svg><script>alert(1)</script></svg>"],
  ["an onload handler", '<svg onload="alert(1)"/>'],
  ["a bare handler", "<svg onload><path d='M0 0'/></svg>"],
  [
    "the reviewer's text payload",
    '<svg viewBox="0 0 1 1"><text>x="</text><svg onload=alert(1)>"</text></svg>',
  ],
  [
    "the reviewer's rect payload",
    '<svg viewBox="0 0 9 9"><text>fill=\'</text><rect width="9" height="9" onmouseover=alert(1) />\'</text></svg>',
  ],
  [
    "a tag inside a double-quoted value",
    '<svg><text x="</text><svg onload=alert(1)>"></text></svg>',
  ],
  [
    "a tag inside a single-quoted value",
    "<svg><text x='</text><svg onload=alert(1)>'></text></svg>",
  ],
  [
    "a nested svg inside a value",
    '<svg><path d="<svg onload=alert(1)>"/></svg>',
  ],
  ["a > inside a value", '<svg><path d="a>b"/></svg>'],
  ["an unclosed double quote", '<svg><path d="M0 0/></svg>'],
  ["an unclosed single quote", "<svg><path d='M0 0/></svg>"],
  ["an unterminated tag", '<svg><path d="M0 0"'],
  ["an unterminated open tag name", "<svg><path"],
  ["a stray < in text", "<svg><text>a < b</text></svg>"],
  ["a < before a space", "<svg>< script>alert(1)</script></svg>"],
  ["a comment", "<svg><!-- x --></svg>"],
  ["CDATA", "<svg><![CDATA[x]]></svg>"],
  ["a processing instruction", '<svg><?xml version="1.0"?></svg>'],
  ["a doctype", "<!DOCTYPE svg><svg></svg>"],
  [
    "an entity-encoded < in a value",
    '<svg><path d="&lt;svg onload=alert(1)&gt;"/></svg>',
  ],
  [
    "a numeric entity in a value",
    '<svg><path d="&#60;svg onload=alert(1)&#62;"/></svg>',
  ],
  ["a hex entity in a value", '<svg><path d="&#x3c;"/></svg>'],
  [
    "an href to javascript:",
    '<svg><a href="javascript:alert(1)"><circle r="4"/></a></svg>',
  ],
  [
    "an xlink:href to javascript:",
    '<svg><a xlink:href="javascript:alert(1)"><circle r="4"/></a></svg>',
  ],
  ["an upper-case HREF", '<svg><path HREF="JavaScript:alert(1)"/></svg>'],
  [
    "an href with leading whitespace",
    '<svg><path href=" \tjavascript:alert(1)"/></svg>',
  ],
  [
    "an href on an allowed shape",
    '<svg><circle r="4" href="javascript:alert(1)"/></svg>',
  ],
  [
    "a use element to a remote file",
    '<svg><use href="http://evil.example/x.svg#a"/></svg>',
  ],
  ["an image element", '<svg><image href="http://evil.example/x.png"/></svg>'],
  [
    "a style value with url(",
    '<svg><rect style="fill:url(http://evil.example/x)"/></svg>',
  ],
  ["a style element", "<svg><style>rect{fill:url(x)}</style></svg>"],
  [
    "an animate targeting href",
    '<svg><a><animate attributeName="href" values="javascript:alert(1)"/></a></svg>',
  ],
  [
    "a set targeting href",
    '<svg><a><set attributeName="href" to="javascript:alert(1)"/></a></svg>',
  ],
  ["an upper-case SCRIPT", "<svg><SCRIPT>alert(1)</SCRIPT></svg>"],
  [
    "a mixed-case foreignObject",
    "<svg><ForeignObject><p>hi</p></ForeignObject></svg>",
  ],
  ["an event handler in upper case", '<svg ONLOAD="alert(1)"/>'],
  [
    "a handler after a quoted value without a space",
    '<svg x="1"onload="alert(1)"/>',
  ],
  ["a handler after a slash", "<svg/onload=alert(1)>"],
  ["a non-breaking space before a handler", "<svg onload=alert(1)>"],
  ["a vertical tab before a handler", "<svg\u000bonload=alert(1)>"],
  [
    "an attribute glued to a quoted value",
    '<svg><path d="M0 0"fill="red"/></svg>',
  ],
  ["an end tag with attributes", '<svg></svg onload="x">'],
  ["a tag name followed by junk", "<svg><g\u0000x></g></svg>"],
  [
    "an attribute value with a backtick handler",
    "<svg><g a=`x onload=y`></g></svg>",
  ],
  ["an equals sign in an unquoted value", "<svg><g a=b=c onload=1></g></svg>"],
  ["a NUL byte in text", "<svg><text>a\u0000b</text></svg>"],
] as const

describe("isSafeInlineSvg", () => {
  it.each(SAFE.map((svg, i) => [i, svg] as const))(
    "accepts safe picture %i",
    (_i, svg) => {
      expect(isSafeInlineSvg(svg)).toBe(true)
    },
  )

  it.each(HOSTILE)("rejects %s", (_label, svg) => {
    expect(isSafeInlineSvg(svg)).toBe(false)
  })
})
