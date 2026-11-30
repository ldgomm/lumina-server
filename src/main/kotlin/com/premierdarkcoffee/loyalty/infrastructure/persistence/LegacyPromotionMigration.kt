package com.premierdarkcoffee.loyalty.infrastructure.persistence

import java.sql.Connection

internal object LegacyPromotionMigration {
    fun apply(c: Connection) {
        val sql=requireNotNull(javaClass.getResource("/com/premierdarkcoffee/loyalty/infrastructure/persistence/migrations/V015.sql")).readText()
        val hash=SqlFingerprint.checksum(sql)
        val old=c.one("SELECT checksum FROM comeback_migrations WHERE version=15"){it.getString(1)}
        check(old==null || old==hash){"Migration V015 changed beyond formatting."}
        if(old==null){c.createStatement().use { it.execute(sql) };c.exec("INSERT INTO comeback_migrations(version,checksum) VALUES(15,?)",hash)}
    }
}
