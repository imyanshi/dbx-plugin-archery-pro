package rpc

import (
	"context"
	"net/url"
	"os/exec"
	"regexp"
	"runtime"
	"strings"
)

var traceID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$`)
var logAddress = regexp.MustCompile(`^https://[^/?#{}\\\s]+[/?#]`)

func traceURL(template, id string) string {
	if !traceID.MatchString(id) || !logAddress.MatchString(template) || strings.Count(template, "{traceId}") != 1 || strings.ContainsAny(template, "\\ \t\r\n") {
		return ""
	}
	raw := strings.Replace(template, "{traceId}", id, 1)
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Scheme != "https" {
		return ""
	}
	return raw
}

func (s *Service) openTrace(ctx context.Context, r Request) (any, *Error) {
	target := traceURL(r.TraceTemplate, r.TraceID)
	if target == "" {
		return nil, invalidParams("Invalid HTTPS log URL or trace ID")
	}
	// Only the template saved for this connection can be used as a destination.
	result, stateErr := s.getUIState(r)
	if stateErr != nil {
		return nil, stateErr
	}
	state, _ := result.(map[string]any)["state"].(map[string]any)
	config, _ := state["deskTools"].(map[string]any)
	if config["trace"] != r.TraceTemplate {
		return nil, invalidParams("Save the log URL for this environment first")
	}
	var command *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		command = exec.CommandContext(ctx, "/usr/bin/open", target)
	case "linux":
		command = exec.CommandContext(ctx, "xdg-open", target)
	case "windows":
		command = exec.CommandContext(ctx, "explorer.exe", target)
	default:
		return nil, invalidParams("Unsupported platform")
	}
	if err := command.Run(); err != nil {
		return nil, &Error{Code: -32000, Kind: "internal", Message: "internal: unable to open log URL"}
	}
	return map[string]any{"success": true}, nil
}
