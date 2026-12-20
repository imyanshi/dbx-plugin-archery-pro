// Modified by imyanshi for Archery Pro, based on nixing178/dbx-plugin-archery v0.1.0.
//go:build !windows && !darwin

package rpc

// 未实现原生保存对话框的平台不自动写入。
func promptSavePathOS(defaultName, initialDir string) (string, bool, error) {
	return "", true, nil
}
