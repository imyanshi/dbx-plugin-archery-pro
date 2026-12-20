package rpc

import (
	"context"
	_ "embed"
	"errors"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

//go:embed savefile_darwin.applescript
var saveDialogScript string

// 文件名和初始目录作为独立参数传入，文件内容不传给对话框。
func promptSavePathOS(defaultName, initialDir string) (string, bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	out, err := exec.CommandContext(ctx, "/usr/bin/osascript", "-e", saveDialogScript, defaultName, initialDir).Output()
	if err != nil {
		return "", false, err
	}
	path := strings.TrimSuffix(string(out), "\n")
	if path == "" {
		return "", true, nil
	}
	if !filepath.IsAbs(path) {
		return "", false, errors.New("expected an absolute save path")
	}
	return path, false, nil
}
