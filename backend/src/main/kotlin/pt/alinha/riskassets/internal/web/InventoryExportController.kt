package pt.alinha.riskassets.internal.web

import org.springframework.http.ContentDisposition
import org.springframework.http.HttpHeaders
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.riskassets.internal.InventoryExport
import java.nio.charset.StandardCharsets

/** `GET /api/risk-assets/export`: the inventory as a CSV file for the CNCS (risk-assets#7). Same permission as the list. */
@RestController
class InventoryExportController(private val export: InventoryExport) {

    @RequiresPermission("asset", "read")
    @GetMapping("/api/risk-assets/export")
    fun export(): ResponseEntity<ByteArray> {
        // The byte order mark makes spreadsheets (Excel) read the file as UTF-8, so the accents stay intact.
        val body = BOM + export.csv().toByteArray(StandardCharsets.UTF_8)
        return ResponseEntity.ok()
            .contentType(MediaType("text", "csv", StandardCharsets.UTF_8))
            .header(
                HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment().filename(InventoryExport.FILENAME).build().toString(),
            )
            .body(body)
    }

    private companion object {
        val BOM = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())
    }
}
