import { Box, Table, Text } from "@chakra-ui/react";
import { SHIFT_CSV_HEADER, type ShiftCsvRow } from "./csv";

/** CSVの中身を、ファイルと同じ行と列の表で見せる。すべての行を出し、幅が足りないときは表の中を横にスクロールする。 */
export function ShiftExportCsvPreview({ rows }: { rows: readonly ShiftCsvRow[] }) {
  return (
    <Box as="section" aria-label="CSVのプレビュー" p={4}>
      <Box maxW="760px" mx="auto" bg="white" borderWidth="1px" borderRadius="l2" overflowX="auto" tabIndex={0}>
        <Table.Root size="md" minW="520px" aria-label="CSVの中身">
          <Table.Header>
            <Table.Row bg="gray.50">
              {SHIFT_CSV_HEADER.map((label) => (
                <Table.ColumnHeader key={label} whiteSpace="nowrap">
                  {label}
                </Table.ColumnHeader>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((row, rowIndex) => (
              // 同じ名前のスタッフが同じ日に並ぶと値だけでは区別できないため、行の位置を使う。行は並べ替えない。
              <Table.Row key={rowIndex}>
                {row.map((value, columnIndex) => (
                  <Table.Cell key={SHIFT_CSV_HEADER[columnIndex]} whiteSpace="nowrap" fontVariantNumeric="tabular-nums">
                    {value}
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
        {rows.length === 0 && (
          <Text px={4} py={6} textAlign="center" color="fg.muted">
            勤務がありません
          </Text>
        )}
      </Box>
    </Box>
  );
}
