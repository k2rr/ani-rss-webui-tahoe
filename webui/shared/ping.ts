/** 4.0.6 用 Result.success(String) 把 Java UUID 写入 message。普通成功文案不能当作实例标识。 */
export function instanceFromPing(response?: {data?: unknown; message?: unknown} | null): string {
    if (typeof response?.data === 'string' && response.data) return response.data
    const message = response?.message
    return typeof message === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(message) ? message : ''
}
