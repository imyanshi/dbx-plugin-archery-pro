package rpc

import "testing"

func TestTraceURL(t *testing.T) {
	tpl := "https://logs.example.com/search?q={traceId}"
	if traceURL(tpl, "ab-123") != "https://logs.example.com/search?q=ab-123" {
		t.Fatal("valid URL")
	}
	for _, raw := range []string{"file:///x/{traceId}", "https://{traceId}.example.com/", "https://x@y/{traceId}", "https://x/{traceId}/{traceId}", "http://x/{traceId}"} {
		if traceURL(raw, "abc") != "" {
			t.Fatal(raw)
		}
	}
	if traceURL(tpl, "abc&x=1") != "" {
		t.Fatal("query injection")
	}
}
