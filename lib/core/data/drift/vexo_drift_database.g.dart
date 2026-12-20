// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'vexo_drift_database.dart';

// ignore_for_file: type=lint
class $PostsTable extends Posts with TableInfo<$PostsTable, Post> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PostsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jsonMeta = const VerificationMeta('json');
  @override
  late final GeneratedColumn<String> json = GeneratedColumn<String>(
    'json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<int> updatedAt = GeneratedColumn<int>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [id, json, updatedAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'posts';
  @override
  VerificationContext validateIntegrity(
    Insertable<Post> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('json')) {
      context.handle(
        _jsonMeta,
        json.isAcceptableOrUnknown(data['json']!, _jsonMeta),
      );
    } else if (isInserting) {
      context.missing(_jsonMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  Post map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return Post(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      json: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}json'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $PostsTable createAlias(String alias) {
    return $PostsTable(attachedDatabase, alias);
  }
}

class Post extends DataClass implements Insertable<Post> {
  final String id;
  final String json;
  final int updatedAt;
  const Post({required this.id, required this.json, required this.updatedAt});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['json'] = Variable<String>(json);
    map['updated_at'] = Variable<int>(updatedAt);
    return map;
  }

  PostsCompanion toCompanion(bool nullToAbsent) {
    return PostsCompanion(
      id: Value(id),
      json: Value(json),
      updatedAt: Value(updatedAt),
    );
  }

  factory Post.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return Post(
      id: serializer.fromJson<String>(json['id']),
      json: serializer.fromJson<String>(json['json']),
      updatedAt: serializer.fromJson<int>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'json': serializer.toJson<String>(json),
      'updatedAt': serializer.toJson<int>(updatedAt),
    };
  }

  Post copyWith({String? id, String? json, int? updatedAt}) => Post(
    id: id ?? this.id,
    json: json ?? this.json,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  Post copyWithCompanion(PostsCompanion data) {
    return Post(
      id: data.id.present ? data.id.value : this.id,
      json: data.json.present ? data.json.value : this.json,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('Post(')
          ..write('id: $id, ')
          ..write('json: $json, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, json, updatedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is Post &&
          other.id == this.id &&
          other.json == this.json &&
          other.updatedAt == this.updatedAt);
}

class PostsCompanion extends UpdateCompanion<Post> {
  final Value<String> id;
  final Value<String> json;
  final Value<int> updatedAt;
  final Value<int> rowid;
  const PostsCompanion({
    this.id = const Value.absent(),
    this.json = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  PostsCompanion.insert({
    required String id,
    required String json,
    required int updatedAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       json = Value(json),
       updatedAt = Value(updatedAt);
  static Insertable<Post> custom({
    Expression<String>? id,
    Expression<String>? json,
    Expression<int>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (json != null) 'json': json,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  PostsCompanion copyWith({
    Value<String>? id,
    Value<String>? json,
    Value<int>? updatedAt,
    Value<int>? rowid,
  }) {
    return PostsCompanion(
      id: id ?? this.id,
      json: json ?? this.json,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (json.present) {
      map['json'] = Variable<String>(json.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<int>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PostsCompanion(')
          ..write('id: $id, ')
          ..write('json: $json, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $FeedMembersTable extends FeedMembers
    with TableInfo<$FeedMembersTable, FeedMember> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $FeedMembersTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _segmentMeta = const VerificationMeta(
    'segment',
  );
  @override
  late final GeneratedColumn<String> segment = GeneratedColumn<String>(
    'segment',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _postIdMeta = const VerificationMeta('postId');
  @override
  late final GeneratedColumn<String> postId = GeneratedColumn<String>(
    'post_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _positionMeta = const VerificationMeta(
    'position',
  );
  @override
  late final GeneratedColumn<int> position = GeneratedColumn<int>(
    'position',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [segment, postId, position];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'feed_members';
  @override
  VerificationContext validateIntegrity(
    Insertable<FeedMember> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('segment')) {
      context.handle(
        _segmentMeta,
        segment.isAcceptableOrUnknown(data['segment']!, _segmentMeta),
      );
    } else if (isInserting) {
      context.missing(_segmentMeta);
    }
    if (data.containsKey('post_id')) {
      context.handle(
        _postIdMeta,
        postId.isAcceptableOrUnknown(data['post_id']!, _postIdMeta),
      );
    } else if (isInserting) {
      context.missing(_postIdMeta);
    }
    if (data.containsKey('position')) {
      context.handle(
        _positionMeta,
        position.isAcceptableOrUnknown(data['position']!, _positionMeta),
      );
    } else if (isInserting) {
      context.missing(_positionMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {segment, postId};
  @override
  FeedMember map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return FeedMember(
      segment: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}segment'],
      )!,
      postId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}post_id'],
      )!,
      position: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}position'],
      )!,
    );
  }

  @override
  $FeedMembersTable createAlias(String alias) {
    return $FeedMembersTable(attachedDatabase, alias);
  }
}

class FeedMember extends DataClass implements Insertable<FeedMember> {
  final String segment;
  final String postId;
  final int position;
  const FeedMember({
    required this.segment,
    required this.postId,
    required this.position,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['segment'] = Variable<String>(segment);
    map['post_id'] = Variable<String>(postId);
    map['position'] = Variable<int>(position);
    return map;
  }

  FeedMembersCompanion toCompanion(bool nullToAbsent) {
    return FeedMembersCompanion(
      segment: Value(segment),
      postId: Value(postId),
      position: Value(position),
    );
  }

  factory FeedMember.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return FeedMember(
      segment: serializer.fromJson<String>(json['segment']),
      postId: serializer.fromJson<String>(json['postId']),
      position: serializer.fromJson<int>(json['position']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'segment': serializer.toJson<String>(segment),
      'postId': serializer.toJson<String>(postId),
      'position': serializer.toJson<int>(position),
    };
  }

  FeedMember copyWith({String? segment, String? postId, int? position}) =>
      FeedMember(
        segment: segment ?? this.segment,
        postId: postId ?? this.postId,
        position: position ?? this.position,
      );
  FeedMember copyWithCompanion(FeedMembersCompanion data) {
    return FeedMember(
      segment: data.segment.present ? data.segment.value : this.segment,
      postId: data.postId.present ? data.postId.value : this.postId,
      position: data.position.present ? data.position.value : this.position,
    );
  }

  @override
  String toString() {
    return (StringBuffer('FeedMember(')
          ..write('segment: $segment, ')
          ..write('postId: $postId, ')
          ..write('position: $position')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(segment, postId, position);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is FeedMember &&
          other.segment == this.segment &&
          other.postId == this.postId &&
          other.position == this.position);
}

class FeedMembersCompanion extends UpdateCompanion<FeedMember> {
  final Value<String> segment;
  final Value<String> postId;
  final Value<int> position;
  final Value<int> rowid;
  const FeedMembersCompanion({
    this.segment = const Value.absent(),
    this.postId = const Value.absent(),
    this.position = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  FeedMembersCompanion.insert({
    required String segment,
    required String postId,
    required int position,
    this.rowid = const Value.absent(),
  }) : segment = Value(segment),
       postId = Value(postId),
       position = Value(position);
  static Insertable<FeedMember> custom({
    Expression<String>? segment,
    Expression<String>? postId,
    Expression<int>? position,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (segment != null) 'segment': segment,
      if (postId != null) 'post_id': postId,
      if (position != null) 'position': position,
      if (rowid != null) 'rowid': rowid,
    });
  }

  FeedMembersCompanion copyWith({
    Value<String>? segment,
    Value<String>? postId,
    Value<int>? position,
    Value<int>? rowid,
  }) {
    return FeedMembersCompanion(
      segment: segment ?? this.segment,
      postId: postId ?? this.postId,
      position: position ?? this.position,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (segment.present) {
      map['segment'] = Variable<String>(segment.value);
    }
    if (postId.present) {
      map['post_id'] = Variable<String>(postId.value);
    }
    if (position.present) {
      map['position'] = Variable<int>(position.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('FeedMembersCompanion(')
          ..write('segment: $segment, ')
          ..write('postId: $postId, ')
          ..write('position: $position, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $FeedCursorsTable extends FeedCursors
    with TableInfo<$FeedCursorsTable, FeedCursor> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $FeedCursorsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _segmentMeta = const VerificationMeta(
    'segment',
  );
  @override
  late final GeneratedColumn<String> segment = GeneratedColumn<String>(
    'segment',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _cursorMeta = const VerificationMeta('cursor');
  @override
  late final GeneratedColumn<String> cursor = GeneratedColumn<String>(
    'cursor',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [segment, cursor];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'feed_cursors';
  @override
  VerificationContext validateIntegrity(
    Insertable<FeedCursor> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('segment')) {
      context.handle(
        _segmentMeta,
        segment.isAcceptableOrUnknown(data['segment']!, _segmentMeta),
      );
    } else if (isInserting) {
      context.missing(_segmentMeta);
    }
    if (data.containsKey('cursor')) {
      context.handle(
        _cursorMeta,
        cursor.isAcceptableOrUnknown(data['cursor']!, _cursorMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {segment};
  @override
  FeedCursor map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return FeedCursor(
      segment: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}segment'],
      )!,
      cursor: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}cursor'],
      ),
    );
  }

  @override
  $FeedCursorsTable createAlias(String alias) {
    return $FeedCursorsTable(attachedDatabase, alias);
  }
}

class FeedCursor extends DataClass implements Insertable<FeedCursor> {
  final String segment;
  final String? cursor;
  const FeedCursor({required this.segment, this.cursor});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['segment'] = Variable<String>(segment);
    if (!nullToAbsent || cursor != null) {
      map['cursor'] = Variable<String>(cursor);
    }
    return map;
  }

  FeedCursorsCompanion toCompanion(bool nullToAbsent) {
    return FeedCursorsCompanion(
      segment: Value(segment),
      cursor: cursor == null && nullToAbsent
          ? const Value.absent()
          : Value(cursor),
    );
  }

  factory FeedCursor.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return FeedCursor(
      segment: serializer.fromJson<String>(json['segment']),
      cursor: serializer.fromJson<String?>(json['cursor']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'segment': serializer.toJson<String>(segment),
      'cursor': serializer.toJson<String?>(cursor),
    };
  }

  FeedCursor copyWith({
    String? segment,
    Value<String?> cursor = const Value.absent(),
  }) => FeedCursor(
    segment: segment ?? this.segment,
    cursor: cursor.present ? cursor.value : this.cursor,
  );
  FeedCursor copyWithCompanion(FeedCursorsCompanion data) {
    return FeedCursor(
      segment: data.segment.present ? data.segment.value : this.segment,
      cursor: data.cursor.present ? data.cursor.value : this.cursor,
    );
  }

  @override
  String toString() {
    return (StringBuffer('FeedCursor(')
          ..write('segment: $segment, ')
          ..write('cursor: $cursor')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(segment, cursor);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is FeedCursor &&
          other.segment == this.segment &&
          other.cursor == this.cursor);
}

class FeedCursorsCompanion extends UpdateCompanion<FeedCursor> {
  final Value<String> segment;
  final Value<String?> cursor;
  final Value<int> rowid;
  const FeedCursorsCompanion({
    this.segment = const Value.absent(),
    this.cursor = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  FeedCursorsCompanion.insert({
    required String segment,
    this.cursor = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : segment = Value(segment);
  static Insertable<FeedCursor> custom({
    Expression<String>? segment,
    Expression<String>? cursor,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (segment != null) 'segment': segment,
      if (cursor != null) 'cursor': cursor,
      if (rowid != null) 'rowid': rowid,
    });
  }

  FeedCursorsCompanion copyWith({
    Value<String>? segment,
    Value<String?>? cursor,
    Value<int>? rowid,
  }) {
    return FeedCursorsCompanion(
      segment: segment ?? this.segment,
      cursor: cursor ?? this.cursor,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (segment.present) {
      map['segment'] = Variable<String>(segment.value);
    }
    if (cursor.present) {
      map['cursor'] = Variable<String>(cursor.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('FeedCursorsCompanion(')
          ..write('segment: $segment, ')
          ..write('cursor: $cursor, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $DraftsTable extends Drafts with TableInfo<$DraftsTable, Draft> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $DraftsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jsonMeta = const VerificationMeta('json');
  @override
  late final GeneratedColumn<String> json = GeneratedColumn<String>(
    'json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<int> updatedAt = GeneratedColumn<int>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [id, json, updatedAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'drafts';
  @override
  VerificationContext validateIntegrity(
    Insertable<Draft> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('json')) {
      context.handle(
        _jsonMeta,
        json.isAcceptableOrUnknown(data['json']!, _jsonMeta),
      );
    } else if (isInserting) {
      context.missing(_jsonMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  Draft map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return Draft(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      json: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}json'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $DraftsTable createAlias(String alias) {
    return $DraftsTable(attachedDatabase, alias);
  }
}

class Draft extends DataClass implements Insertable<Draft> {
  final String id;
  final String json;
  final int updatedAt;
  const Draft({required this.id, required this.json, required this.updatedAt});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['json'] = Variable<String>(json);
    map['updated_at'] = Variable<int>(updatedAt);
    return map;
  }

  DraftsCompanion toCompanion(bool nullToAbsent) {
    return DraftsCompanion(
      id: Value(id),
      json: Value(json),
      updatedAt: Value(updatedAt),
    );
  }

  factory Draft.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return Draft(
      id: serializer.fromJson<String>(json['id']),
      json: serializer.fromJson<String>(json['json']),
      updatedAt: serializer.fromJson<int>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'json': serializer.toJson<String>(json),
      'updatedAt': serializer.toJson<int>(updatedAt),
    };
  }

  Draft copyWith({String? id, String? json, int? updatedAt}) => Draft(
    id: id ?? this.id,
    json: json ?? this.json,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  Draft copyWithCompanion(DraftsCompanion data) {
    return Draft(
      id: data.id.present ? data.id.value : this.id,
      json: data.json.present ? data.json.value : this.json,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('Draft(')
          ..write('id: $id, ')
          ..write('json: $json, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, json, updatedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is Draft &&
          other.id == this.id &&
          other.json == this.json &&
          other.updatedAt == this.updatedAt);
}

class DraftsCompanion extends UpdateCompanion<Draft> {
  final Value<String> id;
  final Value<String> json;
  final Value<int> updatedAt;
  final Value<int> rowid;
  const DraftsCompanion({
    this.id = const Value.absent(),
    this.json = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  DraftsCompanion.insert({
    required String id,
    required String json,
    required int updatedAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       json = Value(json),
       updatedAt = Value(updatedAt);
  static Insertable<Draft> custom({
    Expression<String>? id,
    Expression<String>? json,
    Expression<int>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (json != null) 'json': json,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  DraftsCompanion copyWith({
    Value<String>? id,
    Value<String>? json,
    Value<int>? updatedAt,
    Value<int>? rowid,
  }) {
    return DraftsCompanion(
      id: id ?? this.id,
      json: json ?? this.json,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (json.present) {
      map['json'] = Variable<String>(json.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<int>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('DraftsCompanion(')
          ..write('id: $id, ')
          ..write('json: $json, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $SignalQueueTable extends SignalQueue
    with TableInfo<$SignalQueueTable, SignalQueueData> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SignalQueueTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _seqMeta = const VerificationMeta('seq');
  @override
  late final GeneratedColumn<int> seq = GeneratedColumn<int>(
    'seq',
    aliasedName,
    false,
    hasAutoIncrement: true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'PRIMARY KEY AUTOINCREMENT',
    ),
  );
  static const VerificationMeta _jsonMeta = const VerificationMeta('json');
  @override
  late final GeneratedColumn<String> json = GeneratedColumn<String>(
    'json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [seq, json, createdAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'signal_queue';
  @override
  VerificationContext validateIntegrity(
    Insertable<SignalQueueData> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('seq')) {
      context.handle(
        _seqMeta,
        seq.isAcceptableOrUnknown(data['seq']!, _seqMeta),
      );
    }
    if (data.containsKey('json')) {
      context.handle(
        _jsonMeta,
        json.isAcceptableOrUnknown(data['json']!, _jsonMeta),
      );
    } else if (isInserting) {
      context.missing(_jsonMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {seq};
  @override
  SignalQueueData map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return SignalQueueData(
      seq: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}seq'],
      )!,
      json: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}json'],
      )!,
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}created_at'],
      )!,
    );
  }

  @override
  $SignalQueueTable createAlias(String alias) {
    return $SignalQueueTable(attachedDatabase, alias);
  }
}

class SignalQueueData extends DataClass implements Insertable<SignalQueueData> {
  final int seq;
  final String json;
  final int createdAt;
  const SignalQueueData({
    required this.seq,
    required this.json,
    required this.createdAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['seq'] = Variable<int>(seq);
    map['json'] = Variable<String>(json);
    map['created_at'] = Variable<int>(createdAt);
    return map;
  }

  SignalQueueCompanion toCompanion(bool nullToAbsent) {
    return SignalQueueCompanion(
      seq: Value(seq),
      json: Value(json),
      createdAt: Value(createdAt),
    );
  }

  factory SignalQueueData.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return SignalQueueData(
      seq: serializer.fromJson<int>(json['seq']),
      json: serializer.fromJson<String>(json['json']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'seq': serializer.toJson<int>(seq),
      'json': serializer.toJson<String>(json),
      'createdAt': serializer.toJson<int>(createdAt),
    };
  }

  SignalQueueData copyWith({int? seq, String? json, int? createdAt}) =>
      SignalQueueData(
        seq: seq ?? this.seq,
        json: json ?? this.json,
        createdAt: createdAt ?? this.createdAt,
      );
  SignalQueueData copyWithCompanion(SignalQueueCompanion data) {
    return SignalQueueData(
      seq: data.seq.present ? data.seq.value : this.seq,
      json: data.json.present ? data.json.value : this.json,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('SignalQueueData(')
          ..write('seq: $seq, ')
          ..write('json: $json, ')
          ..write('createdAt: $createdAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(seq, json, createdAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is SignalQueueData &&
          other.seq == this.seq &&
          other.json == this.json &&
          other.createdAt == this.createdAt);
}

class SignalQueueCompanion extends UpdateCompanion<SignalQueueData> {
  final Value<int> seq;
  final Value<String> json;
  final Value<int> createdAt;
  const SignalQueueCompanion({
    this.seq = const Value.absent(),
    this.json = const Value.absent(),
    this.createdAt = const Value.absent(),
  });
  SignalQueueCompanion.insert({
    this.seq = const Value.absent(),
    required String json,
    required int createdAt,
  }) : json = Value(json),
       createdAt = Value(createdAt);
  static Insertable<SignalQueueData> custom({
    Expression<int>? seq,
    Expression<String>? json,
    Expression<int>? createdAt,
  }) {
    return RawValuesInsertable({
      if (seq != null) 'seq': seq,
      if (json != null) 'json': json,
      if (createdAt != null) 'created_at': createdAt,
    });
  }

  SignalQueueCompanion copyWith({
    Value<int>? seq,
    Value<String>? json,
    Value<int>? createdAt,
  }) {
    return SignalQueueCompanion(
      seq: seq ?? this.seq,
      json: json ?? this.json,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (seq.present) {
      map['seq'] = Variable<int>(seq.value);
    }
    if (json.present) {
      map['json'] = Variable<String>(json.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SignalQueueCompanion(')
          ..write('seq: $seq, ')
          ..write('json: $json, ')
          ..write('createdAt: $createdAt')
          ..write(')'))
        .toString();
  }
}

class $PreferenceEntriesTable extends PreferenceEntries
    with TableInfo<$PreferenceEntriesTable, PreferenceEntry> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PreferenceEntriesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _keyMeta = const VerificationMeta('key');
  @override
  late final GeneratedColumn<String> key = GeneratedColumn<String>(
    'key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jsonMeta = const VerificationMeta('json');
  @override
  late final GeneratedColumn<String> json = GeneratedColumn<String>(
    'json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [key, json];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'preference_entries';
  @override
  VerificationContext validateIntegrity(
    Insertable<PreferenceEntry> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('key')) {
      context.handle(
        _keyMeta,
        key.isAcceptableOrUnknown(data['key']!, _keyMeta),
      );
    } else if (isInserting) {
      context.missing(_keyMeta);
    }
    if (data.containsKey('json')) {
      context.handle(
        _jsonMeta,
        json.isAcceptableOrUnknown(data['json']!, _jsonMeta),
      );
    } else if (isInserting) {
      context.missing(_jsonMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {key};
  @override
  PreferenceEntry map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PreferenceEntry(
      key: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}key'],
      )!,
      json: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}json'],
      )!,
    );
  }

  @override
  $PreferenceEntriesTable createAlias(String alias) {
    return $PreferenceEntriesTable(attachedDatabase, alias);
  }
}

class PreferenceEntry extends DataClass implements Insertable<PreferenceEntry> {
  final String key;
  final String json;
  const PreferenceEntry({required this.key, required this.json});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['key'] = Variable<String>(key);
    map['json'] = Variable<String>(json);
    return map;
  }

  PreferenceEntriesCompanion toCompanion(bool nullToAbsent) {
    return PreferenceEntriesCompanion(key: Value(key), json: Value(json));
  }

  factory PreferenceEntry.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PreferenceEntry(
      key: serializer.fromJson<String>(json['key']),
      json: serializer.fromJson<String>(json['json']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'key': serializer.toJson<String>(key),
      'json': serializer.toJson<String>(json),
    };
  }

  PreferenceEntry copyWith({String? key, String? json}) =>
      PreferenceEntry(key: key ?? this.key, json: json ?? this.json);
  PreferenceEntry copyWithCompanion(PreferenceEntriesCompanion data) {
    return PreferenceEntry(
      key: data.key.present ? data.key.value : this.key,
      json: data.json.present ? data.json.value : this.json,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PreferenceEntry(')
          ..write('key: $key, ')
          ..write('json: $json')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(key, json);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PreferenceEntry &&
          other.key == this.key &&
          other.json == this.json);
}

class PreferenceEntriesCompanion extends UpdateCompanion<PreferenceEntry> {
  final Value<String> key;
  final Value<String> json;
  final Value<int> rowid;
  const PreferenceEntriesCompanion({
    this.key = const Value.absent(),
    this.json = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  PreferenceEntriesCompanion.insert({
    required String key,
    required String json,
    this.rowid = const Value.absent(),
  }) : key = Value(key),
       json = Value(json);
  static Insertable<PreferenceEntry> custom({
    Expression<String>? key,
    Expression<String>? json,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (key != null) 'key': key,
      if (json != null) 'json': json,
      if (rowid != null) 'rowid': rowid,
    });
  }

  PreferenceEntriesCompanion copyWith({
    Value<String>? key,
    Value<String>? json,
    Value<int>? rowid,
  }) {
    return PreferenceEntriesCompanion(
      key: key ?? this.key,
      json: json ?? this.json,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (key.present) {
      map['key'] = Variable<String>(key.value);
    }
    if (json.present) {
      map['json'] = Variable<String>(json.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PreferenceEntriesCompanion(')
          ..write('key: $key, ')
          ..write('json: $json, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $KvEntriesTable extends KvEntries
    with TableInfo<$KvEntriesTable, KvEntry> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $KvEntriesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _keyMeta = const VerificationMeta('key');
  @override
  late final GeneratedColumn<String> key = GeneratedColumn<String>(
    'key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jsonMeta = const VerificationMeta('json');
  @override
  late final GeneratedColumn<String> json = GeneratedColumn<String>(
    'json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [key, json];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'kv_entries';
  @override
  VerificationContext validateIntegrity(
    Insertable<KvEntry> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('key')) {
      context.handle(
        _keyMeta,
        key.isAcceptableOrUnknown(data['key']!, _keyMeta),
      );
    } else if (isInserting) {
      context.missing(_keyMeta);
    }
    if (data.containsKey('json')) {
      context.handle(
        _jsonMeta,
        json.isAcceptableOrUnknown(data['json']!, _jsonMeta),
      );
    } else if (isInserting) {
      context.missing(_jsonMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {key};
  @override
  KvEntry map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return KvEntry(
      key: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}key'],
      )!,
      json: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}json'],
      )!,
    );
  }

  @override
  $KvEntriesTable createAlias(String alias) {
    return $KvEntriesTable(attachedDatabase, alias);
  }
}

class KvEntry extends DataClass implements Insertable<KvEntry> {
  final String key;
  final String json;
  const KvEntry({required this.key, required this.json});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['key'] = Variable<String>(key);
    map['json'] = Variable<String>(json);
    return map;
  }

  KvEntriesCompanion toCompanion(bool nullToAbsent) {
    return KvEntriesCompanion(key: Value(key), json: Value(json));
  }

  factory KvEntry.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return KvEntry(
      key: serializer.fromJson<String>(json['key']),
      json: serializer.fromJson<String>(json['json']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'key': serializer.toJson<String>(key),
      'json': serializer.toJson<String>(json),
    };
  }

  KvEntry copyWith({String? key, String? json}) =>
      KvEntry(key: key ?? this.key, json: json ?? this.json);
  KvEntry copyWithCompanion(KvEntriesCompanion data) {
    return KvEntry(
      key: data.key.present ? data.key.value : this.key,
      json: data.json.present ? data.json.value : this.json,
    );
  }

  @override
  String toString() {
    return (StringBuffer('KvEntry(')
          ..write('key: $key, ')
          ..write('json: $json')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(key, json);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is KvEntry && other.key == this.key && other.json == this.json);
}

class KvEntriesCompanion extends UpdateCompanion<KvEntry> {
  final Value<String> key;
  final Value<String> json;
  final Value<int> rowid;
  const KvEntriesCompanion({
    this.key = const Value.absent(),
    this.json = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  KvEntriesCompanion.insert({
    required String key,
    required String json,
    this.rowid = const Value.absent(),
  }) : key = Value(key),
       json = Value(json);
  static Insertable<KvEntry> custom({
    Expression<String>? key,
    Expression<String>? json,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (key != null) 'key': key,
      if (json != null) 'json': json,
      if (rowid != null) 'rowid': rowid,
    });
  }

  KvEntriesCompanion copyWith({
    Value<String>? key,
    Value<String>? json,
    Value<int>? rowid,
  }) {
    return KvEntriesCompanion(
      key: key ?? this.key,
      json: json ?? this.json,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (key.present) {
      map['key'] = Variable<String>(key.value);
    }
    if (json.present) {
      map['json'] = Variable<String>(json.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('KvEntriesCompanion(')
          ..write('key: $key, ')
          ..write('json: $json, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $AnnouncementSeenTable extends AnnouncementSeen
    with TableInfo<$AnnouncementSeenTable, AnnouncementSeenData> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $AnnouncementSeenTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _versionMeta = const VerificationMeta(
    'version',
  );
  @override
  late final GeneratedColumn<String> version = GeneratedColumn<String>(
    'version',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [id, version];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'announcement_seen';
  @override
  VerificationContext validateIntegrity(
    Insertable<AnnouncementSeenData> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('version')) {
      context.handle(
        _versionMeta,
        version.isAcceptableOrUnknown(data['version']!, _versionMeta),
      );
    } else if (isInserting) {
      context.missing(_versionMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  AnnouncementSeenData map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return AnnouncementSeenData(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}id'],
      )!,
      version: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}version'],
      )!,
    );
  }

  @override
  $AnnouncementSeenTable createAlias(String alias) {
    return $AnnouncementSeenTable(attachedDatabase, alias);
  }
}

class AnnouncementSeenData extends DataClass
    implements Insertable<AnnouncementSeenData> {
  final int id;
  final String version;
  const AnnouncementSeenData({required this.id, required this.version});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    map['version'] = Variable<String>(version);
    return map;
  }

  AnnouncementSeenCompanion toCompanion(bool nullToAbsent) {
    return AnnouncementSeenCompanion(id: Value(id), version: Value(version));
  }

  factory AnnouncementSeenData.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return AnnouncementSeenData(
      id: serializer.fromJson<int>(json['id']),
      version: serializer.fromJson<String>(json['version']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'version': serializer.toJson<String>(version),
    };
  }

  AnnouncementSeenData copyWith({int? id, String? version}) =>
      AnnouncementSeenData(id: id ?? this.id, version: version ?? this.version);
  AnnouncementSeenData copyWithCompanion(AnnouncementSeenCompanion data) {
    return AnnouncementSeenData(
      id: data.id.present ? data.id.value : this.id,
      version: data.version.present ? data.version.value : this.version,
    );
  }

  @override
  String toString() {
    return (StringBuffer('AnnouncementSeenData(')
          ..write('id: $id, ')
          ..write('version: $version')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, version);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is AnnouncementSeenData &&
          other.id == this.id &&
          other.version == this.version);
}

class AnnouncementSeenCompanion extends UpdateCompanion<AnnouncementSeenData> {
  final Value<int> id;
  final Value<String> version;
  const AnnouncementSeenCompanion({
    this.id = const Value.absent(),
    this.version = const Value.absent(),
  });
  AnnouncementSeenCompanion.insert({
    this.id = const Value.absent(),
    required String version,
  }) : version = Value(version);
  static Insertable<AnnouncementSeenData> custom({
    Expression<int>? id,
    Expression<String>? version,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (version != null) 'version': version,
    });
  }

  AnnouncementSeenCompanion copyWith({Value<int>? id, Value<String>? version}) {
    return AnnouncementSeenCompanion(
      id: id ?? this.id,
      version: version ?? this.version,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (version.present) {
      map['version'] = Variable<String>(version.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('AnnouncementSeenCompanion(')
          ..write('id: $id, ')
          ..write('version: $version')
          ..write(')'))
        .toString();
  }
}

class $WeatherCacheTable extends WeatherCache
    with TableInfo<$WeatherCacheTable, WeatherCacheData> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $WeatherCacheTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _jsonMeta = const VerificationMeta('json');
  @override
  late final GeneratedColumn<String> json = GeneratedColumn<String>(
    'json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchedAtMeta = const VerificationMeta(
    'fetchedAt',
  );
  @override
  late final GeneratedColumn<int> fetchedAt = GeneratedColumn<int>(
    'fetched_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [id, json, fetchedAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'weather_cache';
  @override
  VerificationContext validateIntegrity(
    Insertable<WeatherCacheData> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('json')) {
      context.handle(
        _jsonMeta,
        json.isAcceptableOrUnknown(data['json']!, _jsonMeta),
      );
    } else if (isInserting) {
      context.missing(_jsonMeta);
    }
    if (data.containsKey('fetched_at')) {
      context.handle(
        _fetchedAtMeta,
        fetchedAt.isAcceptableOrUnknown(data['fetched_at']!, _fetchedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_fetchedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  WeatherCacheData map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return WeatherCacheData(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}id'],
      )!,
      json: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}json'],
      )!,
      fetchedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetched_at'],
      )!,
    );
  }

  @override
  $WeatherCacheTable createAlias(String alias) {
    return $WeatherCacheTable(attachedDatabase, alias);
  }
}

class WeatherCacheData extends DataClass
    implements Insertable<WeatherCacheData> {
  final int id;
  final String json;
  final int fetchedAt;
  const WeatherCacheData({
    required this.id,
    required this.json,
    required this.fetchedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    map['json'] = Variable<String>(json);
    map['fetched_at'] = Variable<int>(fetchedAt);
    return map;
  }

  WeatherCacheCompanion toCompanion(bool nullToAbsent) {
    return WeatherCacheCompanion(
      id: Value(id),
      json: Value(json),
      fetchedAt: Value(fetchedAt),
    );
  }

  factory WeatherCacheData.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return WeatherCacheData(
      id: serializer.fromJson<int>(json['id']),
      json: serializer.fromJson<String>(json['json']),
      fetchedAt: serializer.fromJson<int>(json['fetchedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'json': serializer.toJson<String>(json),
      'fetchedAt': serializer.toJson<int>(fetchedAt),
    };
  }

  WeatherCacheData copyWith({int? id, String? json, int? fetchedAt}) =>
      WeatherCacheData(
        id: id ?? this.id,
        json: json ?? this.json,
        fetchedAt: fetchedAt ?? this.fetchedAt,
      );
  WeatherCacheData copyWithCompanion(WeatherCacheCompanion data) {
    return WeatherCacheData(
      id: data.id.present ? data.id.value : this.id,
      json: data.json.present ? data.json.value : this.json,
      fetchedAt: data.fetchedAt.present ? data.fetchedAt.value : this.fetchedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('WeatherCacheData(')
          ..write('id: $id, ')
          ..write('json: $json, ')
          ..write('fetchedAt: $fetchedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, json, fetchedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is WeatherCacheData &&
          other.id == this.id &&
          other.json == this.json &&
          other.fetchedAt == this.fetchedAt);
}

class WeatherCacheCompanion extends UpdateCompanion<WeatherCacheData> {
  final Value<int> id;
  final Value<String> json;
  final Value<int> fetchedAt;
  const WeatherCacheCompanion({
    this.id = const Value.absent(),
    this.json = const Value.absent(),
    this.fetchedAt = const Value.absent(),
  });
  WeatherCacheCompanion.insert({
    this.id = const Value.absent(),
    required String json,
    required int fetchedAt,
  }) : json = Value(json),
       fetchedAt = Value(fetchedAt);
  static Insertable<WeatherCacheData> custom({
    Expression<int>? id,
    Expression<String>? json,
    Expression<int>? fetchedAt,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (json != null) 'json': json,
      if (fetchedAt != null) 'fetched_at': fetchedAt,
    });
  }

  WeatherCacheCompanion copyWith({
    Value<int>? id,
    Value<String>? json,
    Value<int>? fetchedAt,
  }) {
    return WeatherCacheCompanion(
      id: id ?? this.id,
      json: json ?? this.json,
      fetchedAt: fetchedAt ?? this.fetchedAt,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (json.present) {
      map['json'] = Variable<String>(json.value);
    }
    if (fetchedAt.present) {
      map['fetched_at'] = Variable<int>(fetchedAt.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('WeatherCacheCompanion(')
          ..write('id: $id, ')
          ..write('json: $json, ')
          ..write('fetchedAt: $fetchedAt')
          ..write(')'))
        .toString();
  }
}

class $EncryptedHistoryTable extends EncryptedHistory
    with TableInfo<$EncryptedHistoryTable, EncryptedHistoryData> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $EncryptedHistoryTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _conversationIdMeta = const VerificationMeta(
    'conversationId',
  );
  @override
  late final GeneratedColumn<String> conversationId = GeneratedColumn<String>(
    'conversation_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _messageIdMeta = const VerificationMeta(
    'messageId',
  );
  @override
  late final GeneratedColumn<String> messageId = GeneratedColumn<String>(
    'message_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _ciphertextMeta = const VerificationMeta(
    'ciphertext',
  );
  @override
  late final GeneratedColumn<String> ciphertext = GeneratedColumn<String>(
    'ciphertext',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<int> updatedAt = GeneratedColumn<int>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    conversationId,
    messageId,
    ciphertext,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'encrypted_history';
  @override
  VerificationContext validateIntegrity(
    Insertable<EncryptedHistoryData> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('conversation_id')) {
      context.handle(
        _conversationIdMeta,
        conversationId.isAcceptableOrUnknown(
          data['conversation_id']!,
          _conversationIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_conversationIdMeta);
    }
    if (data.containsKey('message_id')) {
      context.handle(
        _messageIdMeta,
        messageId.isAcceptableOrUnknown(data['message_id']!, _messageIdMeta),
      );
    } else if (isInserting) {
      context.missing(_messageIdMeta);
    }
    if (data.containsKey('ciphertext')) {
      context.handle(
        _ciphertextMeta,
        ciphertext.isAcceptableOrUnknown(data['ciphertext']!, _ciphertextMeta),
      );
    } else if (isInserting) {
      context.missing(_ciphertextMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {conversationId, messageId};
  @override
  EncryptedHistoryData map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return EncryptedHistoryData(
      conversationId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}conversation_id'],
      )!,
      messageId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}message_id'],
      )!,
      ciphertext: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}ciphertext'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $EncryptedHistoryTable createAlias(String alias) {
    return $EncryptedHistoryTable(attachedDatabase, alias);
  }
}

class EncryptedHistoryData extends DataClass
    implements Insertable<EncryptedHistoryData> {
  final String conversationId;
  final String messageId;
  final String ciphertext;
  final int updatedAt;
  const EncryptedHistoryData({
    required this.conversationId,
    required this.messageId,
    required this.ciphertext,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['conversation_id'] = Variable<String>(conversationId);
    map['message_id'] = Variable<String>(messageId);
    map['ciphertext'] = Variable<String>(ciphertext);
    map['updated_at'] = Variable<int>(updatedAt);
    return map;
  }

  EncryptedHistoryCompanion toCompanion(bool nullToAbsent) {
    return EncryptedHistoryCompanion(
      conversationId: Value(conversationId),
      messageId: Value(messageId),
      ciphertext: Value(ciphertext),
      updatedAt: Value(updatedAt),
    );
  }

  factory EncryptedHistoryData.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return EncryptedHistoryData(
      conversationId: serializer.fromJson<String>(json['conversationId']),
      messageId: serializer.fromJson<String>(json['messageId']),
      ciphertext: serializer.fromJson<String>(json['ciphertext']),
      updatedAt: serializer.fromJson<int>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'conversationId': serializer.toJson<String>(conversationId),
      'messageId': serializer.toJson<String>(messageId),
      'ciphertext': serializer.toJson<String>(ciphertext),
      'updatedAt': serializer.toJson<int>(updatedAt),
    };
  }

  EncryptedHistoryData copyWith({
    String? conversationId,
    String? messageId,
    String? ciphertext,
    int? updatedAt,
  }) => EncryptedHistoryData(
    conversationId: conversationId ?? this.conversationId,
    messageId: messageId ?? this.messageId,
    ciphertext: ciphertext ?? this.ciphertext,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  EncryptedHistoryData copyWithCompanion(EncryptedHistoryCompanion data) {
    return EncryptedHistoryData(
      conversationId: data.conversationId.present
          ? data.conversationId.value
          : this.conversationId,
      messageId: data.messageId.present ? data.messageId.value : this.messageId,
      ciphertext: data.ciphertext.present
          ? data.ciphertext.value
          : this.ciphertext,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('EncryptedHistoryData(')
          ..write('conversationId: $conversationId, ')
          ..write('messageId: $messageId, ')
          ..write('ciphertext: $ciphertext, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(conversationId, messageId, ciphertext, updatedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is EncryptedHistoryData &&
          other.conversationId == this.conversationId &&
          other.messageId == this.messageId &&
          other.ciphertext == this.ciphertext &&
          other.updatedAt == this.updatedAt);
}

class EncryptedHistoryCompanion extends UpdateCompanion<EncryptedHistoryData> {
  final Value<String> conversationId;
  final Value<String> messageId;
  final Value<String> ciphertext;
  final Value<int> updatedAt;
  final Value<int> rowid;
  const EncryptedHistoryCompanion({
    this.conversationId = const Value.absent(),
    this.messageId = const Value.absent(),
    this.ciphertext = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  EncryptedHistoryCompanion.insert({
    required String conversationId,
    required String messageId,
    required String ciphertext,
    required int updatedAt,
    this.rowid = const Value.absent(),
  }) : conversationId = Value(conversationId),
       messageId = Value(messageId),
       ciphertext = Value(ciphertext),
       updatedAt = Value(updatedAt);
  static Insertable<EncryptedHistoryData> custom({
    Expression<String>? conversationId,
    Expression<String>? messageId,
    Expression<String>? ciphertext,
    Expression<int>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (conversationId != null) 'conversation_id': conversationId,
      if (messageId != null) 'message_id': messageId,
      if (ciphertext != null) 'ciphertext': ciphertext,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  EncryptedHistoryCompanion copyWith({
    Value<String>? conversationId,
    Value<String>? messageId,
    Value<String>? ciphertext,
    Value<int>? updatedAt,
    Value<int>? rowid,
  }) {
    return EncryptedHistoryCompanion(
      conversationId: conversationId ?? this.conversationId,
      messageId: messageId ?? this.messageId,
      ciphertext: ciphertext ?? this.ciphertext,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (conversationId.present) {
      map['conversation_id'] = Variable<String>(conversationId.value);
    }
    if (messageId.present) {
      map['message_id'] = Variable<String>(messageId.value);
    }
    if (ciphertext.present) {
      map['ciphertext'] = Variable<String>(ciphertext.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<int>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('EncryptedHistoryCompanion(')
          ..write('conversationId: $conversationId, ')
          ..write('messageId: $messageId, ')
          ..write('ciphertext: $ciphertext, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $EncryptedDraftsTable extends EncryptedDrafts
    with TableInfo<$EncryptedDraftsTable, EncryptedDraft> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $EncryptedDraftsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _conversationIdMeta = const VerificationMeta(
    'conversationId',
  );
  @override
  late final GeneratedColumn<String> conversationId = GeneratedColumn<String>(
    'conversation_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _ciphertextMeta = const VerificationMeta(
    'ciphertext',
  );
  @override
  late final GeneratedColumn<String> ciphertext = GeneratedColumn<String>(
    'ciphertext',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<int> updatedAt = GeneratedColumn<int>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [conversationId, ciphertext, updatedAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'encrypted_drafts';
  @override
  VerificationContext validateIntegrity(
    Insertable<EncryptedDraft> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('conversation_id')) {
      context.handle(
        _conversationIdMeta,
        conversationId.isAcceptableOrUnknown(
          data['conversation_id']!,
          _conversationIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_conversationIdMeta);
    }
    if (data.containsKey('ciphertext')) {
      context.handle(
        _ciphertextMeta,
        ciphertext.isAcceptableOrUnknown(data['ciphertext']!, _ciphertextMeta),
      );
    } else if (isInserting) {
      context.missing(_ciphertextMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {conversationId};
  @override
  EncryptedDraft map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return EncryptedDraft(
      conversationId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}conversation_id'],
      )!,
      ciphertext: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}ciphertext'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $EncryptedDraftsTable createAlias(String alias) {
    return $EncryptedDraftsTable(attachedDatabase, alias);
  }
}

class EncryptedDraft extends DataClass implements Insertable<EncryptedDraft> {
  final String conversationId;
  final String ciphertext;
  final int updatedAt;
  const EncryptedDraft({
    required this.conversationId,
    required this.ciphertext,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['conversation_id'] = Variable<String>(conversationId);
    map['ciphertext'] = Variable<String>(ciphertext);
    map['updated_at'] = Variable<int>(updatedAt);
    return map;
  }

  EncryptedDraftsCompanion toCompanion(bool nullToAbsent) {
    return EncryptedDraftsCompanion(
      conversationId: Value(conversationId),
      ciphertext: Value(ciphertext),
      updatedAt: Value(updatedAt),
    );
  }

  factory EncryptedDraft.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return EncryptedDraft(
      conversationId: serializer.fromJson<String>(json['conversationId']),
      ciphertext: serializer.fromJson<String>(json['ciphertext']),
      updatedAt: serializer.fromJson<int>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'conversationId': serializer.toJson<String>(conversationId),
      'ciphertext': serializer.toJson<String>(ciphertext),
      'updatedAt': serializer.toJson<int>(updatedAt),
    };
  }

  EncryptedDraft copyWith({
    String? conversationId,
    String? ciphertext,
    int? updatedAt,
  }) => EncryptedDraft(
    conversationId: conversationId ?? this.conversationId,
    ciphertext: ciphertext ?? this.ciphertext,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  EncryptedDraft copyWithCompanion(EncryptedDraftsCompanion data) {
    return EncryptedDraft(
      conversationId: data.conversationId.present
          ? data.conversationId.value
          : this.conversationId,
      ciphertext: data.ciphertext.present
          ? data.ciphertext.value
          : this.ciphertext,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('EncryptedDraft(')
          ..write('conversationId: $conversationId, ')
          ..write('ciphertext: $ciphertext, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(conversationId, ciphertext, updatedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is EncryptedDraft &&
          other.conversationId == this.conversationId &&
          other.ciphertext == this.ciphertext &&
          other.updatedAt == this.updatedAt);
}

class EncryptedDraftsCompanion extends UpdateCompanion<EncryptedDraft> {
  final Value<String> conversationId;
  final Value<String> ciphertext;
  final Value<int> updatedAt;
  final Value<int> rowid;
  const EncryptedDraftsCompanion({
    this.conversationId = const Value.absent(),
    this.ciphertext = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  EncryptedDraftsCompanion.insert({
    required String conversationId,
    required String ciphertext,
    required int updatedAt,
    this.rowid = const Value.absent(),
  }) : conversationId = Value(conversationId),
       ciphertext = Value(ciphertext),
       updatedAt = Value(updatedAt);
  static Insertable<EncryptedDraft> custom({
    Expression<String>? conversationId,
    Expression<String>? ciphertext,
    Expression<int>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (conversationId != null) 'conversation_id': conversationId,
      if (ciphertext != null) 'ciphertext': ciphertext,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  EncryptedDraftsCompanion copyWith({
    Value<String>? conversationId,
    Value<String>? ciphertext,
    Value<int>? updatedAt,
    Value<int>? rowid,
  }) {
    return EncryptedDraftsCompanion(
      conversationId: conversationId ?? this.conversationId,
      ciphertext: ciphertext ?? this.ciphertext,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (conversationId.present) {
      map['conversation_id'] = Variable<String>(conversationId.value);
    }
    if (ciphertext.present) {
      map['ciphertext'] = Variable<String>(ciphertext.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<int>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('EncryptedDraftsCompanion(')
          ..write('conversationId: $conversationId, ')
          ..write('ciphertext: $ciphertext, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OlmStateTable extends OlmState
    with TableInfo<$OlmStateTable, OlmStateData> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OlmStateTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _accountIdMeta = const VerificationMeta(
    'accountId',
  );
  @override
  late final GeneratedColumn<String> accountId = GeneratedColumn<String>(
    'account_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sealedBlobMeta = const VerificationMeta(
    'sealedBlob',
  );
  @override
  late final GeneratedColumn<String> sealedBlob = GeneratedColumn<String>(
    'sealed_blob',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [accountId, sealedBlob];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'vexo_olm_state';
  @override
  VerificationContext validateIntegrity(
    Insertable<OlmStateData> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('account_id')) {
      context.handle(
        _accountIdMeta,
        accountId.isAcceptableOrUnknown(data['account_id']!, _accountIdMeta),
      );
    } else if (isInserting) {
      context.missing(_accountIdMeta);
    }
    if (data.containsKey('sealed_blob')) {
      context.handle(
        _sealedBlobMeta,
        sealedBlob.isAcceptableOrUnknown(data['sealed_blob']!, _sealedBlobMeta),
      );
    } else if (isInserting) {
      context.missing(_sealedBlobMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {accountId};
  @override
  OlmStateData map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OlmStateData(
      accountId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}account_id'],
      )!,
      sealedBlob: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}sealed_blob'],
      )!,
    );
  }

  @override
  $OlmStateTable createAlias(String alias) {
    return $OlmStateTable(attachedDatabase, alias);
  }
}

class OlmStateData extends DataClass implements Insertable<OlmStateData> {
  final String accountId;
  final String sealedBlob;
  const OlmStateData({required this.accountId, required this.sealedBlob});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['account_id'] = Variable<String>(accountId);
    map['sealed_blob'] = Variable<String>(sealedBlob);
    return map;
  }

  OlmStateCompanion toCompanion(bool nullToAbsent) {
    return OlmStateCompanion(
      accountId: Value(accountId),
      sealedBlob: Value(sealedBlob),
    );
  }

  factory OlmStateData.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OlmStateData(
      accountId: serializer.fromJson<String>(json['accountId']),
      sealedBlob: serializer.fromJson<String>(json['sealedBlob']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'accountId': serializer.toJson<String>(accountId),
      'sealedBlob': serializer.toJson<String>(sealedBlob),
    };
  }

  OlmStateData copyWith({String? accountId, String? sealedBlob}) =>
      OlmStateData(
        accountId: accountId ?? this.accountId,
        sealedBlob: sealedBlob ?? this.sealedBlob,
      );
  OlmStateData copyWithCompanion(OlmStateCompanion data) {
    return OlmStateData(
      accountId: data.accountId.present ? data.accountId.value : this.accountId,
      sealedBlob: data.sealedBlob.present
          ? data.sealedBlob.value
          : this.sealedBlob,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OlmStateData(')
          ..write('accountId: $accountId, ')
          ..write('sealedBlob: $sealedBlob')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(accountId, sealedBlob);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OlmStateData &&
          other.accountId == this.accountId &&
          other.sealedBlob == this.sealedBlob);
}

class OlmStateCompanion extends UpdateCompanion<OlmStateData> {
  final Value<String> accountId;
  final Value<String> sealedBlob;
  final Value<int> rowid;
  const OlmStateCompanion({
    this.accountId = const Value.absent(),
    this.sealedBlob = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OlmStateCompanion.insert({
    required String accountId,
    required String sealedBlob,
    this.rowid = const Value.absent(),
  }) : accountId = Value(accountId),
       sealedBlob = Value(sealedBlob);
  static Insertable<OlmStateData> custom({
    Expression<String>? accountId,
    Expression<String>? sealedBlob,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (accountId != null) 'account_id': accountId,
      if (sealedBlob != null) 'sealed_blob': sealedBlob,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OlmStateCompanion copyWith({
    Value<String>? accountId,
    Value<String>? sealedBlob,
    Value<int>? rowid,
  }) {
    return OlmStateCompanion(
      accountId: accountId ?? this.accountId,
      sealedBlob: sealedBlob ?? this.sealedBlob,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (accountId.present) {
      map['account_id'] = Variable<String>(accountId.value);
    }
    if (sealedBlob.present) {
      map['sealed_blob'] = Variable<String>(sealedBlob.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OlmStateCompanion(')
          ..write('accountId: $accountId, ')
          ..write('sealedBlob: $sealedBlob, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OlmReceiptTable extends OlmReceipt
    with TableInfo<$OlmReceiptTable, OlmReceiptData> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OlmReceiptTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _accountIdMeta = const VerificationMeta(
    'accountId',
  );
  @override
  late final GeneratedColumn<String> accountId = GeneratedColumn<String>(
    'account_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _receiptIdMeta = const VerificationMeta(
    'receiptId',
  );
  @override
  late final GeneratedColumn<String> receiptId = GeneratedColumn<String>(
    'receipt_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sealedBlobMeta = const VerificationMeta(
    'sealedBlob',
  );
  @override
  late final GeneratedColumn<String> sealedBlob = GeneratedColumn<String>(
    'sealed_blob',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [accountId, receiptId, sealedBlob];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'vexo_olm_receipt';
  @override
  VerificationContext validateIntegrity(
    Insertable<OlmReceiptData> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('account_id')) {
      context.handle(
        _accountIdMeta,
        accountId.isAcceptableOrUnknown(data['account_id']!, _accountIdMeta),
      );
    } else if (isInserting) {
      context.missing(_accountIdMeta);
    }
    if (data.containsKey('receipt_id')) {
      context.handle(
        _receiptIdMeta,
        receiptId.isAcceptableOrUnknown(data['receipt_id']!, _receiptIdMeta),
      );
    } else if (isInserting) {
      context.missing(_receiptIdMeta);
    }
    if (data.containsKey('sealed_blob')) {
      context.handle(
        _sealedBlobMeta,
        sealedBlob.isAcceptableOrUnknown(data['sealed_blob']!, _sealedBlobMeta),
      );
    } else if (isInserting) {
      context.missing(_sealedBlobMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {accountId, receiptId};
  @override
  OlmReceiptData map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OlmReceiptData(
      accountId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}account_id'],
      )!,
      receiptId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}receipt_id'],
      )!,
      sealedBlob: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}sealed_blob'],
      )!,
    );
  }

  @override
  $OlmReceiptTable createAlias(String alias) {
    return $OlmReceiptTable(attachedDatabase, alias);
  }
}

class OlmReceiptData extends DataClass implements Insertable<OlmReceiptData> {
  final String accountId;
  final String receiptId;
  final String sealedBlob;
  const OlmReceiptData({
    required this.accountId,
    required this.receiptId,
    required this.sealedBlob,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['account_id'] = Variable<String>(accountId);
    map['receipt_id'] = Variable<String>(receiptId);
    map['sealed_blob'] = Variable<String>(sealedBlob);
    return map;
  }

  OlmReceiptCompanion toCompanion(bool nullToAbsent) {
    return OlmReceiptCompanion(
      accountId: Value(accountId),
      receiptId: Value(receiptId),
      sealedBlob: Value(sealedBlob),
    );
  }

  factory OlmReceiptData.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OlmReceiptData(
      accountId: serializer.fromJson<String>(json['accountId']),
      receiptId: serializer.fromJson<String>(json['receiptId']),
      sealedBlob: serializer.fromJson<String>(json['sealedBlob']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'accountId': serializer.toJson<String>(accountId),
      'receiptId': serializer.toJson<String>(receiptId),
      'sealedBlob': serializer.toJson<String>(sealedBlob),
    };
  }

  OlmReceiptData copyWith({
    String? accountId,
    String? receiptId,
    String? sealedBlob,
  }) => OlmReceiptData(
    accountId: accountId ?? this.accountId,
    receiptId: receiptId ?? this.receiptId,
    sealedBlob: sealedBlob ?? this.sealedBlob,
  );
  OlmReceiptData copyWithCompanion(OlmReceiptCompanion data) {
    return OlmReceiptData(
      accountId: data.accountId.present ? data.accountId.value : this.accountId,
      receiptId: data.receiptId.present ? data.receiptId.value : this.receiptId,
      sealedBlob: data.sealedBlob.present
          ? data.sealedBlob.value
          : this.sealedBlob,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OlmReceiptData(')
          ..write('accountId: $accountId, ')
          ..write('receiptId: $receiptId, ')
          ..write('sealedBlob: $sealedBlob')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(accountId, receiptId, sealedBlob);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OlmReceiptData &&
          other.accountId == this.accountId &&
          other.receiptId == this.receiptId &&
          other.sealedBlob == this.sealedBlob);
}

class OlmReceiptCompanion extends UpdateCompanion<OlmReceiptData> {
  final Value<String> accountId;
  final Value<String> receiptId;
  final Value<String> sealedBlob;
  final Value<int> rowid;
  const OlmReceiptCompanion({
    this.accountId = const Value.absent(),
    this.receiptId = const Value.absent(),
    this.sealedBlob = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OlmReceiptCompanion.insert({
    required String accountId,
    required String receiptId,
    required String sealedBlob,
    this.rowid = const Value.absent(),
  }) : accountId = Value(accountId),
       receiptId = Value(receiptId),
       sealedBlob = Value(sealedBlob);
  static Insertable<OlmReceiptData> custom({
    Expression<String>? accountId,
    Expression<String>? receiptId,
    Expression<String>? sealedBlob,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (accountId != null) 'account_id': accountId,
      if (receiptId != null) 'receipt_id': receiptId,
      if (sealedBlob != null) 'sealed_blob': sealedBlob,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OlmReceiptCompanion copyWith({
    Value<String>? accountId,
    Value<String>? receiptId,
    Value<String>? sealedBlob,
    Value<int>? rowid,
  }) {
    return OlmReceiptCompanion(
      accountId: accountId ?? this.accountId,
      receiptId: receiptId ?? this.receiptId,
      sealedBlob: sealedBlob ?? this.sealedBlob,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (accountId.present) {
      map['account_id'] = Variable<String>(accountId.value);
    }
    if (receiptId.present) {
      map['receipt_id'] = Variable<String>(receiptId.value);
    }
    if (sealedBlob.present) {
      map['sealed_blob'] = Variable<String>(sealedBlob.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OlmReceiptCompanion(')
          ..write('accountId: $accountId, ')
          ..write('receiptId: $receiptId, ')
          ..write('sealedBlob: $sealedBlob, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $PrivateOutboxTable extends PrivateOutbox
    with TableInfo<$PrivateOutboxTable, PrivateOutboxData> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PrivateOutboxTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _accountIdMeta = const VerificationMeta(
    'accountId',
  );
  @override
  late final GeneratedColumn<String> accountId = GeneratedColumn<String>(
    'account_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _clientIdMeta = const VerificationMeta(
    'clientId',
  );
  @override
  late final GeneratedColumn<String> clientId = GeneratedColumn<String>(
    'client_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _wireRequestMeta = const VerificationMeta(
    'wireRequest',
  );
  @override
  late final GeneratedColumn<String> wireRequest = GeneratedColumn<String>(
    'wire_request',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _acknowledgedMeta = const VerificationMeta(
    'acknowledged',
  );
  @override
  late final GeneratedColumn<int> acknowledged = GeneratedColumn<int>(
    'acknowledged',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [
    accountId,
    clientId,
    wireRequest,
    acknowledged,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'vexo_private_outbox';
  @override
  VerificationContext validateIntegrity(
    Insertable<PrivateOutboxData> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('account_id')) {
      context.handle(
        _accountIdMeta,
        accountId.isAcceptableOrUnknown(data['account_id']!, _accountIdMeta),
      );
    } else if (isInserting) {
      context.missing(_accountIdMeta);
    }
    if (data.containsKey('client_id')) {
      context.handle(
        _clientIdMeta,
        clientId.isAcceptableOrUnknown(data['client_id']!, _clientIdMeta),
      );
    } else if (isInserting) {
      context.missing(_clientIdMeta);
    }
    if (data.containsKey('wire_request')) {
      context.handle(
        _wireRequestMeta,
        wireRequest.isAcceptableOrUnknown(
          data['wire_request']!,
          _wireRequestMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_wireRequestMeta);
    }
    if (data.containsKey('acknowledged')) {
      context.handle(
        _acknowledgedMeta,
        acknowledged.isAcceptableOrUnknown(
          data['acknowledged']!,
          _acknowledgedMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {accountId, clientId};
  @override
  PrivateOutboxData map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PrivateOutboxData(
      accountId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}account_id'],
      )!,
      clientId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}client_id'],
      )!,
      wireRequest: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}wire_request'],
      )!,
      acknowledged: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}acknowledged'],
      )!,
    );
  }

  @override
  $PrivateOutboxTable createAlias(String alias) {
    return $PrivateOutboxTable(attachedDatabase, alias);
  }
}

class PrivateOutboxData extends DataClass
    implements Insertable<PrivateOutboxData> {
  final String accountId;
  final String clientId;
  final String wireRequest;
  final int acknowledged;
  const PrivateOutboxData({
    required this.accountId,
    required this.clientId,
    required this.wireRequest,
    required this.acknowledged,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['account_id'] = Variable<String>(accountId);
    map['client_id'] = Variable<String>(clientId);
    map['wire_request'] = Variable<String>(wireRequest);
    map['acknowledged'] = Variable<int>(acknowledged);
    return map;
  }

  PrivateOutboxCompanion toCompanion(bool nullToAbsent) {
    return PrivateOutboxCompanion(
      accountId: Value(accountId),
      clientId: Value(clientId),
      wireRequest: Value(wireRequest),
      acknowledged: Value(acknowledged),
    );
  }

  factory PrivateOutboxData.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PrivateOutboxData(
      accountId: serializer.fromJson<String>(json['accountId']),
      clientId: serializer.fromJson<String>(json['clientId']),
      wireRequest: serializer.fromJson<String>(json['wireRequest']),
      acknowledged: serializer.fromJson<int>(json['acknowledged']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'accountId': serializer.toJson<String>(accountId),
      'clientId': serializer.toJson<String>(clientId),
      'wireRequest': serializer.toJson<String>(wireRequest),
      'acknowledged': serializer.toJson<int>(acknowledged),
    };
  }

  PrivateOutboxData copyWith({
    String? accountId,
    String? clientId,
    String? wireRequest,
    int? acknowledged,
  }) => PrivateOutboxData(
    accountId: accountId ?? this.accountId,
    clientId: clientId ?? this.clientId,
    wireRequest: wireRequest ?? this.wireRequest,
    acknowledged: acknowledged ?? this.acknowledged,
  );
  PrivateOutboxData copyWithCompanion(PrivateOutboxCompanion data) {
    return PrivateOutboxData(
      accountId: data.accountId.present ? data.accountId.value : this.accountId,
      clientId: data.clientId.present ? data.clientId.value : this.clientId,
      wireRequest: data.wireRequest.present
          ? data.wireRequest.value
          : this.wireRequest,
      acknowledged: data.acknowledged.present
          ? data.acknowledged.value
          : this.acknowledged,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PrivateOutboxData(')
          ..write('accountId: $accountId, ')
          ..write('clientId: $clientId, ')
          ..write('wireRequest: $wireRequest, ')
          ..write('acknowledged: $acknowledged')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(accountId, clientId, wireRequest, acknowledged);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PrivateOutboxData &&
          other.accountId == this.accountId &&
          other.clientId == this.clientId &&
          other.wireRequest == this.wireRequest &&
          other.acknowledged == this.acknowledged);
}

class PrivateOutboxCompanion extends UpdateCompanion<PrivateOutboxData> {
  final Value<String> accountId;
  final Value<String> clientId;
  final Value<String> wireRequest;
  final Value<int> acknowledged;
  final Value<int> rowid;
  const PrivateOutboxCompanion({
    this.accountId = const Value.absent(),
    this.clientId = const Value.absent(),
    this.wireRequest = const Value.absent(),
    this.acknowledged = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  PrivateOutboxCompanion.insert({
    required String accountId,
    required String clientId,
    required String wireRequest,
    this.acknowledged = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : accountId = Value(accountId),
       clientId = Value(clientId),
       wireRequest = Value(wireRequest);
  static Insertable<PrivateOutboxData> custom({
    Expression<String>? accountId,
    Expression<String>? clientId,
    Expression<String>? wireRequest,
    Expression<int>? acknowledged,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (accountId != null) 'account_id': accountId,
      if (clientId != null) 'client_id': clientId,
      if (wireRequest != null) 'wire_request': wireRequest,
      if (acknowledged != null) 'acknowledged': acknowledged,
      if (rowid != null) 'rowid': rowid,
    });
  }

  PrivateOutboxCompanion copyWith({
    Value<String>? accountId,
    Value<String>? clientId,
    Value<String>? wireRequest,
    Value<int>? acknowledged,
    Value<int>? rowid,
  }) {
    return PrivateOutboxCompanion(
      accountId: accountId ?? this.accountId,
      clientId: clientId ?? this.clientId,
      wireRequest: wireRequest ?? this.wireRequest,
      acknowledged: acknowledged ?? this.acknowledged,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (accountId.present) {
      map['account_id'] = Variable<String>(accountId.value);
    }
    if (clientId.present) {
      map['client_id'] = Variable<String>(clientId.value);
    }
    if (wireRequest.present) {
      map['wire_request'] = Variable<String>(wireRequest.value);
    }
    if (acknowledged.present) {
      map['acknowledged'] = Variable<int>(acknowledged.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PrivateOutboxCompanion(')
          ..write('accountId: $accountId, ')
          ..write('clientId: $clientId, ')
          ..write('wireRequest: $wireRequest, ')
          ..write('acknowledged: $acknowledged, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $PushSeenTable extends PushSeen
    with TableInfo<$PushSeenTable, PushSeenData> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PushSeenTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _accountBindingMeta = const VerificationMeta(
    'accountBinding',
  );
  @override
  late final GeneratedColumn<String> accountBinding = GeneratedColumn<String>(
    'account_binding',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _eventIdMeta = const VerificationMeta(
    'eventId',
  );
  @override
  late final GeneratedColumn<String> eventId = GeneratedColumn<String>(
    'event_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _purposeMeta = const VerificationMeta(
    'purpose',
  );
  @override
  late final GeneratedColumn<String> purpose = GeneratedColumn<String>(
    'purpose',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _seenAtMeta = const VerificationMeta('seenAt');
  @override
  late final GeneratedColumn<int> seenAt = GeneratedColumn<int>(
    'seen_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    accountBinding,
    eventId,
    purpose,
    seenAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'vexo_push_seen';
  @override
  VerificationContext validateIntegrity(
    Insertable<PushSeenData> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('account_binding')) {
      context.handle(
        _accountBindingMeta,
        accountBinding.isAcceptableOrUnknown(
          data['account_binding']!,
          _accountBindingMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_accountBindingMeta);
    }
    if (data.containsKey('event_id')) {
      context.handle(
        _eventIdMeta,
        eventId.isAcceptableOrUnknown(data['event_id']!, _eventIdMeta),
      );
    } else if (isInserting) {
      context.missing(_eventIdMeta);
    }
    if (data.containsKey('purpose')) {
      context.handle(
        _purposeMeta,
        purpose.isAcceptableOrUnknown(data['purpose']!, _purposeMeta),
      );
    } else if (isInserting) {
      context.missing(_purposeMeta);
    }
    if (data.containsKey('seen_at')) {
      context.handle(
        _seenAtMeta,
        seenAt.isAcceptableOrUnknown(data['seen_at']!, _seenAtMeta),
      );
    } else if (isInserting) {
      context.missing(_seenAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {accountBinding, eventId, purpose};
  @override
  PushSeenData map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PushSeenData(
      accountBinding: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}account_binding'],
      )!,
      eventId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}event_id'],
      )!,
      purpose: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}purpose'],
      )!,
      seenAt: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}seen_at'],
      )!,
    );
  }

  @override
  $PushSeenTable createAlias(String alias) {
    return $PushSeenTable(attachedDatabase, alias);
  }
}

class PushSeenData extends DataClass implements Insertable<PushSeenData> {
  final String accountBinding;
  final String eventId;
  final String purpose;
  final int seenAt;
  const PushSeenData({
    required this.accountBinding,
    required this.eventId,
    required this.purpose,
    required this.seenAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['account_binding'] = Variable<String>(accountBinding);
    map['event_id'] = Variable<String>(eventId);
    map['purpose'] = Variable<String>(purpose);
    map['seen_at'] = Variable<int>(seenAt);
    return map;
  }

  PushSeenCompanion toCompanion(bool nullToAbsent) {
    return PushSeenCompanion(
      accountBinding: Value(accountBinding),
      eventId: Value(eventId),
      purpose: Value(purpose),
      seenAt: Value(seenAt),
    );
  }

  factory PushSeenData.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PushSeenData(
      accountBinding: serializer.fromJson<String>(json['accountBinding']),
      eventId: serializer.fromJson<String>(json['eventId']),
      purpose: serializer.fromJson<String>(json['purpose']),
      seenAt: serializer.fromJson<int>(json['seenAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'accountBinding': serializer.toJson<String>(accountBinding),
      'eventId': serializer.toJson<String>(eventId),
      'purpose': serializer.toJson<String>(purpose),
      'seenAt': serializer.toJson<int>(seenAt),
    };
  }

  PushSeenData copyWith({
    String? accountBinding,
    String? eventId,
    String? purpose,
    int? seenAt,
  }) => PushSeenData(
    accountBinding: accountBinding ?? this.accountBinding,
    eventId: eventId ?? this.eventId,
    purpose: purpose ?? this.purpose,
    seenAt: seenAt ?? this.seenAt,
  );
  PushSeenData copyWithCompanion(PushSeenCompanion data) {
    return PushSeenData(
      accountBinding: data.accountBinding.present
          ? data.accountBinding.value
          : this.accountBinding,
      eventId: data.eventId.present ? data.eventId.value : this.eventId,
      purpose: data.purpose.present ? data.purpose.value : this.purpose,
      seenAt: data.seenAt.present ? data.seenAt.value : this.seenAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PushSeenData(')
          ..write('accountBinding: $accountBinding, ')
          ..write('eventId: $eventId, ')
          ..write('purpose: $purpose, ')
          ..write('seenAt: $seenAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(accountBinding, eventId, purpose, seenAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PushSeenData &&
          other.accountBinding == this.accountBinding &&
          other.eventId == this.eventId &&
          other.purpose == this.purpose &&
          other.seenAt == this.seenAt);
}

class PushSeenCompanion extends UpdateCompanion<PushSeenData> {
  final Value<String> accountBinding;
  final Value<String> eventId;
  final Value<String> purpose;
  final Value<int> seenAt;
  final Value<int> rowid;
  const PushSeenCompanion({
    this.accountBinding = const Value.absent(),
    this.eventId = const Value.absent(),
    this.purpose = const Value.absent(),
    this.seenAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  PushSeenCompanion.insert({
    required String accountBinding,
    required String eventId,
    required String purpose,
    required int seenAt,
    this.rowid = const Value.absent(),
  }) : accountBinding = Value(accountBinding),
       eventId = Value(eventId),
       purpose = Value(purpose),
       seenAt = Value(seenAt);
  static Insertable<PushSeenData> custom({
    Expression<String>? accountBinding,
    Expression<String>? eventId,
    Expression<String>? purpose,
    Expression<int>? seenAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (accountBinding != null) 'account_binding': accountBinding,
      if (eventId != null) 'event_id': eventId,
      if (purpose != null) 'purpose': purpose,
      if (seenAt != null) 'seen_at': seenAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  PushSeenCompanion copyWith({
    Value<String>? accountBinding,
    Value<String>? eventId,
    Value<String>? purpose,
    Value<int>? seenAt,
    Value<int>? rowid,
  }) {
    return PushSeenCompanion(
      accountBinding: accountBinding ?? this.accountBinding,
      eventId: eventId ?? this.eventId,
      purpose: purpose ?? this.purpose,
      seenAt: seenAt ?? this.seenAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (accountBinding.present) {
      map['account_binding'] = Variable<String>(accountBinding.value);
    }
    if (eventId.present) {
      map['event_id'] = Variable<String>(eventId.value);
    }
    if (purpose.present) {
      map['purpose'] = Variable<String>(purpose.value);
    }
    if (seenAt.present) {
      map['seen_at'] = Variable<int>(seenAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PushSeenCompanion(')
          ..write('accountBinding: $accountBinding, ')
          ..write('eventId: $eventId, ')
          ..write('purpose: $purpose, ')
          ..write('seenAt: $seenAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

abstract class _$VexoDriftDatabase extends GeneratedDatabase {
  _$VexoDriftDatabase(QueryExecutor e) : super(e);
  $VexoDriftDatabaseManager get managers => $VexoDriftDatabaseManager(this);
  late final $PostsTable posts = $PostsTable(this);
  late final $FeedMembersTable feedMembers = $FeedMembersTable(this);
  late final $FeedCursorsTable feedCursors = $FeedCursorsTable(this);
  late final $DraftsTable drafts = $DraftsTable(this);
  late final $SignalQueueTable signalQueue = $SignalQueueTable(this);
  late final $PreferenceEntriesTable preferenceEntries =
      $PreferenceEntriesTable(this);
  late final $KvEntriesTable kvEntries = $KvEntriesTable(this);
  late final $AnnouncementSeenTable announcementSeen = $AnnouncementSeenTable(
    this,
  );
  late final $WeatherCacheTable weatherCache = $WeatherCacheTable(this);
  late final $EncryptedHistoryTable encryptedHistory = $EncryptedHistoryTable(
    this,
  );
  late final $EncryptedDraftsTable encryptedDrafts = $EncryptedDraftsTable(
    this,
  );
  late final $OlmStateTable olmState = $OlmStateTable(this);
  late final $OlmReceiptTable olmReceipt = $OlmReceiptTable(this);
  late final $PrivateOutboxTable privateOutbox = $PrivateOutboxTable(this);
  late final $PushSeenTable pushSeen = $PushSeenTable(this);
  @override
  Iterable<TableInfo<Table, Object?>> get allTables =>
      allSchemaEntities.whereType<TableInfo<Table, Object?>>();
  @override
  List<DatabaseSchemaEntity> get allSchemaEntities => [
    posts,
    feedMembers,
    feedCursors,
    drafts,
    signalQueue,
    preferenceEntries,
    kvEntries,
    announcementSeen,
    weatherCache,
    encryptedHistory,
    encryptedDrafts,
    olmState,
    olmReceipt,
    privateOutbox,
    pushSeen,
  ];
}

typedef $$PostsTableCreateCompanionBuilder =
    PostsCompanion Function({
      required String id,
      required String json,
      required int updatedAt,
      Value<int> rowid,
    });
typedef $$PostsTableUpdateCompanionBuilder =
    PostsCompanion Function({
      Value<String> id,
      Value<String> json,
      Value<int> updatedAt,
      Value<int> rowid,
    });

class $$PostsTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $PostsTable> {
  $$PostsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$PostsTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $PostsTable> {
  $$PostsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$PostsTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $PostsTable> {
  $$PostsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get json =>
      $composableBuilder(column: $table.json, builder: (column) => column);

  GeneratedColumn<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);
}

class $$PostsTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $PostsTable,
          Post,
          $$PostsTableFilterComposer,
          $$PostsTableOrderingComposer,
          $$PostsTableAnnotationComposer,
          $$PostsTableCreateCompanionBuilder,
          $$PostsTableUpdateCompanionBuilder,
          (Post, BaseReferences<_$VexoDriftDatabase, $PostsTable, Post>),
          Post,
          PrefetchHooks Function()
        > {
  $$PostsTableTableManager(_$VexoDriftDatabase db, $PostsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$PostsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$PostsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$PostsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> json = const Value.absent(),
                Value<int> updatedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PostsCompanion(
                id: id,
                json: json,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String json,
                required int updatedAt,
                Value<int> rowid = const Value.absent(),
              }) => PostsCompanion.insert(
                id: id,
                json: json,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$PostsTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $PostsTable,
      Post,
      $$PostsTableFilterComposer,
      $$PostsTableOrderingComposer,
      $$PostsTableAnnotationComposer,
      $$PostsTableCreateCompanionBuilder,
      $$PostsTableUpdateCompanionBuilder,
      (Post, BaseReferences<_$VexoDriftDatabase, $PostsTable, Post>),
      Post,
      PrefetchHooks Function()
    >;
typedef $$FeedMembersTableCreateCompanionBuilder =
    FeedMembersCompanion Function({
      required String segment,
      required String postId,
      required int position,
      Value<int> rowid,
    });
typedef $$FeedMembersTableUpdateCompanionBuilder =
    FeedMembersCompanion Function({
      Value<String> segment,
      Value<String> postId,
      Value<int> position,
      Value<int> rowid,
    });

class $$FeedMembersTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $FeedMembersTable> {
  $$FeedMembersTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get segment => $composableBuilder(
    column: $table.segment,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get postId => $composableBuilder(
    column: $table.postId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get position => $composableBuilder(
    column: $table.position,
    builder: (column) => ColumnFilters(column),
  );
}

class $$FeedMembersTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $FeedMembersTable> {
  $$FeedMembersTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get segment => $composableBuilder(
    column: $table.segment,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get postId => $composableBuilder(
    column: $table.postId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get position => $composableBuilder(
    column: $table.position,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$FeedMembersTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $FeedMembersTable> {
  $$FeedMembersTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get segment =>
      $composableBuilder(column: $table.segment, builder: (column) => column);

  GeneratedColumn<String> get postId =>
      $composableBuilder(column: $table.postId, builder: (column) => column);

  GeneratedColumn<int> get position =>
      $composableBuilder(column: $table.position, builder: (column) => column);
}

class $$FeedMembersTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $FeedMembersTable,
          FeedMember,
          $$FeedMembersTableFilterComposer,
          $$FeedMembersTableOrderingComposer,
          $$FeedMembersTableAnnotationComposer,
          $$FeedMembersTableCreateCompanionBuilder,
          $$FeedMembersTableUpdateCompanionBuilder,
          (
            FeedMember,
            BaseReferences<_$VexoDriftDatabase, $FeedMembersTable, FeedMember>,
          ),
          FeedMember,
          PrefetchHooks Function()
        > {
  $$FeedMembersTableTableManager(
    _$VexoDriftDatabase db,
    $FeedMembersTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$FeedMembersTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$FeedMembersTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$FeedMembersTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> segment = const Value.absent(),
                Value<String> postId = const Value.absent(),
                Value<int> position = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => FeedMembersCompanion(
                segment: segment,
                postId: postId,
                position: position,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String segment,
                required String postId,
                required int position,
                Value<int> rowid = const Value.absent(),
              }) => FeedMembersCompanion.insert(
                segment: segment,
                postId: postId,
                position: position,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$FeedMembersTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $FeedMembersTable,
      FeedMember,
      $$FeedMembersTableFilterComposer,
      $$FeedMembersTableOrderingComposer,
      $$FeedMembersTableAnnotationComposer,
      $$FeedMembersTableCreateCompanionBuilder,
      $$FeedMembersTableUpdateCompanionBuilder,
      (
        FeedMember,
        BaseReferences<_$VexoDriftDatabase, $FeedMembersTable, FeedMember>,
      ),
      FeedMember,
      PrefetchHooks Function()
    >;
typedef $$FeedCursorsTableCreateCompanionBuilder =
    FeedCursorsCompanion Function({
      required String segment,
      Value<String?> cursor,
      Value<int> rowid,
    });
typedef $$FeedCursorsTableUpdateCompanionBuilder =
    FeedCursorsCompanion Function({
      Value<String> segment,
      Value<String?> cursor,
      Value<int> rowid,
    });

class $$FeedCursorsTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $FeedCursorsTable> {
  $$FeedCursorsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get segment => $composableBuilder(
    column: $table.segment,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get cursor => $composableBuilder(
    column: $table.cursor,
    builder: (column) => ColumnFilters(column),
  );
}

class $$FeedCursorsTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $FeedCursorsTable> {
  $$FeedCursorsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get segment => $composableBuilder(
    column: $table.segment,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get cursor => $composableBuilder(
    column: $table.cursor,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$FeedCursorsTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $FeedCursorsTable> {
  $$FeedCursorsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get segment =>
      $composableBuilder(column: $table.segment, builder: (column) => column);

  GeneratedColumn<String> get cursor =>
      $composableBuilder(column: $table.cursor, builder: (column) => column);
}

class $$FeedCursorsTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $FeedCursorsTable,
          FeedCursor,
          $$FeedCursorsTableFilterComposer,
          $$FeedCursorsTableOrderingComposer,
          $$FeedCursorsTableAnnotationComposer,
          $$FeedCursorsTableCreateCompanionBuilder,
          $$FeedCursorsTableUpdateCompanionBuilder,
          (
            FeedCursor,
            BaseReferences<_$VexoDriftDatabase, $FeedCursorsTable, FeedCursor>,
          ),
          FeedCursor,
          PrefetchHooks Function()
        > {
  $$FeedCursorsTableTableManager(
    _$VexoDriftDatabase db,
    $FeedCursorsTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$FeedCursorsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$FeedCursorsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$FeedCursorsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> segment = const Value.absent(),
                Value<String?> cursor = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => FeedCursorsCompanion(
                segment: segment,
                cursor: cursor,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String segment,
                Value<String?> cursor = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => FeedCursorsCompanion.insert(
                segment: segment,
                cursor: cursor,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$FeedCursorsTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $FeedCursorsTable,
      FeedCursor,
      $$FeedCursorsTableFilterComposer,
      $$FeedCursorsTableOrderingComposer,
      $$FeedCursorsTableAnnotationComposer,
      $$FeedCursorsTableCreateCompanionBuilder,
      $$FeedCursorsTableUpdateCompanionBuilder,
      (
        FeedCursor,
        BaseReferences<_$VexoDriftDatabase, $FeedCursorsTable, FeedCursor>,
      ),
      FeedCursor,
      PrefetchHooks Function()
    >;
typedef $$DraftsTableCreateCompanionBuilder =
    DraftsCompanion Function({
      required String id,
      required String json,
      required int updatedAt,
      Value<int> rowid,
    });
typedef $$DraftsTableUpdateCompanionBuilder =
    DraftsCompanion Function({
      Value<String> id,
      Value<String> json,
      Value<int> updatedAt,
      Value<int> rowid,
    });

class $$DraftsTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $DraftsTable> {
  $$DraftsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$DraftsTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $DraftsTable> {
  $$DraftsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$DraftsTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $DraftsTable> {
  $$DraftsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get json =>
      $composableBuilder(column: $table.json, builder: (column) => column);

  GeneratedColumn<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);
}

class $$DraftsTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $DraftsTable,
          Draft,
          $$DraftsTableFilterComposer,
          $$DraftsTableOrderingComposer,
          $$DraftsTableAnnotationComposer,
          $$DraftsTableCreateCompanionBuilder,
          $$DraftsTableUpdateCompanionBuilder,
          (Draft, BaseReferences<_$VexoDriftDatabase, $DraftsTable, Draft>),
          Draft,
          PrefetchHooks Function()
        > {
  $$DraftsTableTableManager(_$VexoDriftDatabase db, $DraftsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$DraftsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$DraftsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$DraftsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> json = const Value.absent(),
                Value<int> updatedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => DraftsCompanion(
                id: id,
                json: json,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String json,
                required int updatedAt,
                Value<int> rowid = const Value.absent(),
              }) => DraftsCompanion.insert(
                id: id,
                json: json,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$DraftsTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $DraftsTable,
      Draft,
      $$DraftsTableFilterComposer,
      $$DraftsTableOrderingComposer,
      $$DraftsTableAnnotationComposer,
      $$DraftsTableCreateCompanionBuilder,
      $$DraftsTableUpdateCompanionBuilder,
      (Draft, BaseReferences<_$VexoDriftDatabase, $DraftsTable, Draft>),
      Draft,
      PrefetchHooks Function()
    >;
typedef $$SignalQueueTableCreateCompanionBuilder =
    SignalQueueCompanion Function({
      Value<int> seq,
      required String json,
      required int createdAt,
    });
typedef $$SignalQueueTableUpdateCompanionBuilder =
    SignalQueueCompanion Function({
      Value<int> seq,
      Value<String> json,
      Value<int> createdAt,
    });

class $$SignalQueueTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $SignalQueueTable> {
  $$SignalQueueTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get seq => $composableBuilder(
    column: $table.seq,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$SignalQueueTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $SignalQueueTable> {
  $$SignalQueueTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get seq => $composableBuilder(
    column: $table.seq,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$SignalQueueTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $SignalQueueTable> {
  $$SignalQueueTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get seq =>
      $composableBuilder(column: $table.seq, builder: (column) => column);

  GeneratedColumn<String> get json =>
      $composableBuilder(column: $table.json, builder: (column) => column);

  GeneratedColumn<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => column);
}

class $$SignalQueueTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $SignalQueueTable,
          SignalQueueData,
          $$SignalQueueTableFilterComposer,
          $$SignalQueueTableOrderingComposer,
          $$SignalQueueTableAnnotationComposer,
          $$SignalQueueTableCreateCompanionBuilder,
          $$SignalQueueTableUpdateCompanionBuilder,
          (
            SignalQueueData,
            BaseReferences<
              _$VexoDriftDatabase,
              $SignalQueueTable,
              SignalQueueData
            >,
          ),
          SignalQueueData,
          PrefetchHooks Function()
        > {
  $$SignalQueueTableTableManager(
    _$VexoDriftDatabase db,
    $SignalQueueTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$SignalQueueTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$SignalQueueTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$SignalQueueTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> seq = const Value.absent(),
                Value<String> json = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
              }) => SignalQueueCompanion(
                seq: seq,
                json: json,
                createdAt: createdAt,
              ),
          createCompanionCallback:
              ({
                Value<int> seq = const Value.absent(),
                required String json,
                required int createdAt,
              }) => SignalQueueCompanion.insert(
                seq: seq,
                json: json,
                createdAt: createdAt,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$SignalQueueTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $SignalQueueTable,
      SignalQueueData,
      $$SignalQueueTableFilterComposer,
      $$SignalQueueTableOrderingComposer,
      $$SignalQueueTableAnnotationComposer,
      $$SignalQueueTableCreateCompanionBuilder,
      $$SignalQueueTableUpdateCompanionBuilder,
      (
        SignalQueueData,
        BaseReferences<_$VexoDriftDatabase, $SignalQueueTable, SignalQueueData>,
      ),
      SignalQueueData,
      PrefetchHooks Function()
    >;
typedef $$PreferenceEntriesTableCreateCompanionBuilder =
    PreferenceEntriesCompanion Function({
      required String key,
      required String json,
      Value<int> rowid,
    });
typedef $$PreferenceEntriesTableUpdateCompanionBuilder =
    PreferenceEntriesCompanion Function({
      Value<String> key,
      Value<String> json,
      Value<int> rowid,
    });

class $$PreferenceEntriesTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $PreferenceEntriesTable> {
  $$PreferenceEntriesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnFilters(column),
  );
}

class $$PreferenceEntriesTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $PreferenceEntriesTable> {
  $$PreferenceEntriesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$PreferenceEntriesTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $PreferenceEntriesTable> {
  $$PreferenceEntriesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get key =>
      $composableBuilder(column: $table.key, builder: (column) => column);

  GeneratedColumn<String> get json =>
      $composableBuilder(column: $table.json, builder: (column) => column);
}

class $$PreferenceEntriesTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $PreferenceEntriesTable,
          PreferenceEntry,
          $$PreferenceEntriesTableFilterComposer,
          $$PreferenceEntriesTableOrderingComposer,
          $$PreferenceEntriesTableAnnotationComposer,
          $$PreferenceEntriesTableCreateCompanionBuilder,
          $$PreferenceEntriesTableUpdateCompanionBuilder,
          (
            PreferenceEntry,
            BaseReferences<
              _$VexoDriftDatabase,
              $PreferenceEntriesTable,
              PreferenceEntry
            >,
          ),
          PreferenceEntry,
          PrefetchHooks Function()
        > {
  $$PreferenceEntriesTableTableManager(
    _$VexoDriftDatabase db,
    $PreferenceEntriesTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$PreferenceEntriesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$PreferenceEntriesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$PreferenceEntriesTableAnnotationComposer(
                $db: db,
                $table: table,
              ),
          updateCompanionCallback:
              ({
                Value<String> key = const Value.absent(),
                Value<String> json = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PreferenceEntriesCompanion(
                key: key,
                json: json,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String key,
                required String json,
                Value<int> rowid = const Value.absent(),
              }) => PreferenceEntriesCompanion.insert(
                key: key,
                json: json,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$PreferenceEntriesTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $PreferenceEntriesTable,
      PreferenceEntry,
      $$PreferenceEntriesTableFilterComposer,
      $$PreferenceEntriesTableOrderingComposer,
      $$PreferenceEntriesTableAnnotationComposer,
      $$PreferenceEntriesTableCreateCompanionBuilder,
      $$PreferenceEntriesTableUpdateCompanionBuilder,
      (
        PreferenceEntry,
        BaseReferences<
          _$VexoDriftDatabase,
          $PreferenceEntriesTable,
          PreferenceEntry
        >,
      ),
      PreferenceEntry,
      PrefetchHooks Function()
    >;
typedef $$KvEntriesTableCreateCompanionBuilder =
    KvEntriesCompanion Function({
      required String key,
      required String json,
      Value<int> rowid,
    });
typedef $$KvEntriesTableUpdateCompanionBuilder =
    KvEntriesCompanion Function({
      Value<String> key,
      Value<String> json,
      Value<int> rowid,
    });

class $$KvEntriesTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $KvEntriesTable> {
  $$KvEntriesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnFilters(column),
  );
}

class $$KvEntriesTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $KvEntriesTable> {
  $$KvEntriesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$KvEntriesTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $KvEntriesTable> {
  $$KvEntriesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get key =>
      $composableBuilder(column: $table.key, builder: (column) => column);

  GeneratedColumn<String> get json =>
      $composableBuilder(column: $table.json, builder: (column) => column);
}

class $$KvEntriesTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $KvEntriesTable,
          KvEntry,
          $$KvEntriesTableFilterComposer,
          $$KvEntriesTableOrderingComposer,
          $$KvEntriesTableAnnotationComposer,
          $$KvEntriesTableCreateCompanionBuilder,
          $$KvEntriesTableUpdateCompanionBuilder,
          (
            KvEntry,
            BaseReferences<_$VexoDriftDatabase, $KvEntriesTable, KvEntry>,
          ),
          KvEntry,
          PrefetchHooks Function()
        > {
  $$KvEntriesTableTableManager(_$VexoDriftDatabase db, $KvEntriesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$KvEntriesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$KvEntriesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$KvEntriesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> key = const Value.absent(),
                Value<String> json = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => KvEntriesCompanion(key: key, json: json, rowid: rowid),
          createCompanionCallback:
              ({
                required String key,
                required String json,
                Value<int> rowid = const Value.absent(),
              }) =>
                  KvEntriesCompanion.insert(key: key, json: json, rowid: rowid),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$KvEntriesTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $KvEntriesTable,
      KvEntry,
      $$KvEntriesTableFilterComposer,
      $$KvEntriesTableOrderingComposer,
      $$KvEntriesTableAnnotationComposer,
      $$KvEntriesTableCreateCompanionBuilder,
      $$KvEntriesTableUpdateCompanionBuilder,
      (KvEntry, BaseReferences<_$VexoDriftDatabase, $KvEntriesTable, KvEntry>),
      KvEntry,
      PrefetchHooks Function()
    >;
typedef $$AnnouncementSeenTableCreateCompanionBuilder =
    AnnouncementSeenCompanion Function({
      Value<int> id,
      required String version,
    });
typedef $$AnnouncementSeenTableUpdateCompanionBuilder =
    AnnouncementSeenCompanion Function({Value<int> id, Value<String> version});

class $$AnnouncementSeenTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $AnnouncementSeenTable> {
  $$AnnouncementSeenTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get version => $composableBuilder(
    column: $table.version,
    builder: (column) => ColumnFilters(column),
  );
}

class $$AnnouncementSeenTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $AnnouncementSeenTable> {
  $$AnnouncementSeenTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get version => $composableBuilder(
    column: $table.version,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$AnnouncementSeenTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $AnnouncementSeenTable> {
  $$AnnouncementSeenTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get version =>
      $composableBuilder(column: $table.version, builder: (column) => column);
}

class $$AnnouncementSeenTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $AnnouncementSeenTable,
          AnnouncementSeenData,
          $$AnnouncementSeenTableFilterComposer,
          $$AnnouncementSeenTableOrderingComposer,
          $$AnnouncementSeenTableAnnotationComposer,
          $$AnnouncementSeenTableCreateCompanionBuilder,
          $$AnnouncementSeenTableUpdateCompanionBuilder,
          (
            AnnouncementSeenData,
            BaseReferences<
              _$VexoDriftDatabase,
              $AnnouncementSeenTable,
              AnnouncementSeenData
            >,
          ),
          AnnouncementSeenData,
          PrefetchHooks Function()
        > {
  $$AnnouncementSeenTableTableManager(
    _$VexoDriftDatabase db,
    $AnnouncementSeenTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$AnnouncementSeenTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$AnnouncementSeenTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$AnnouncementSeenTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                Value<String> version = const Value.absent(),
              }) => AnnouncementSeenCompanion(id: id, version: version),
          createCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                required String version,
              }) => AnnouncementSeenCompanion.insert(id: id, version: version),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$AnnouncementSeenTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $AnnouncementSeenTable,
      AnnouncementSeenData,
      $$AnnouncementSeenTableFilterComposer,
      $$AnnouncementSeenTableOrderingComposer,
      $$AnnouncementSeenTableAnnotationComposer,
      $$AnnouncementSeenTableCreateCompanionBuilder,
      $$AnnouncementSeenTableUpdateCompanionBuilder,
      (
        AnnouncementSeenData,
        BaseReferences<
          _$VexoDriftDatabase,
          $AnnouncementSeenTable,
          AnnouncementSeenData
        >,
      ),
      AnnouncementSeenData,
      PrefetchHooks Function()
    >;
typedef $$WeatherCacheTableCreateCompanionBuilder =
    WeatherCacheCompanion Function({
      Value<int> id,
      required String json,
      required int fetchedAt,
    });
typedef $$WeatherCacheTableUpdateCompanionBuilder =
    WeatherCacheCompanion Function({
      Value<int> id,
      Value<String> json,
      Value<int> fetchedAt,
    });

class $$WeatherCacheTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $WeatherCacheTable> {
  $$WeatherCacheTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchedAt => $composableBuilder(
    column: $table.fetchedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$WeatherCacheTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $WeatherCacheTable> {
  $$WeatherCacheTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchedAt => $composableBuilder(
    column: $table.fetchedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$WeatherCacheTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $WeatherCacheTable> {
  $$WeatherCacheTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get json =>
      $composableBuilder(column: $table.json, builder: (column) => column);

  GeneratedColumn<int> get fetchedAt =>
      $composableBuilder(column: $table.fetchedAt, builder: (column) => column);
}

class $$WeatherCacheTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $WeatherCacheTable,
          WeatherCacheData,
          $$WeatherCacheTableFilterComposer,
          $$WeatherCacheTableOrderingComposer,
          $$WeatherCacheTableAnnotationComposer,
          $$WeatherCacheTableCreateCompanionBuilder,
          $$WeatherCacheTableUpdateCompanionBuilder,
          (
            WeatherCacheData,
            BaseReferences<
              _$VexoDriftDatabase,
              $WeatherCacheTable,
              WeatherCacheData
            >,
          ),
          WeatherCacheData,
          PrefetchHooks Function()
        > {
  $$WeatherCacheTableTableManager(
    _$VexoDriftDatabase db,
    $WeatherCacheTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$WeatherCacheTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$WeatherCacheTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$WeatherCacheTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                Value<String> json = const Value.absent(),
                Value<int> fetchedAt = const Value.absent(),
              }) => WeatherCacheCompanion(
                id: id,
                json: json,
                fetchedAt: fetchedAt,
              ),
          createCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                required String json,
                required int fetchedAt,
              }) => WeatherCacheCompanion.insert(
                id: id,
                json: json,
                fetchedAt: fetchedAt,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$WeatherCacheTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $WeatherCacheTable,
      WeatherCacheData,
      $$WeatherCacheTableFilterComposer,
      $$WeatherCacheTableOrderingComposer,
      $$WeatherCacheTableAnnotationComposer,
      $$WeatherCacheTableCreateCompanionBuilder,
      $$WeatherCacheTableUpdateCompanionBuilder,
      (
        WeatherCacheData,
        BaseReferences<
          _$VexoDriftDatabase,
          $WeatherCacheTable,
          WeatherCacheData
        >,
      ),
      WeatherCacheData,
      PrefetchHooks Function()
    >;
typedef $$EncryptedHistoryTableCreateCompanionBuilder =
    EncryptedHistoryCompanion Function({
      required String conversationId,
      required String messageId,
      required String ciphertext,
      required int updatedAt,
      Value<int> rowid,
    });
typedef $$EncryptedHistoryTableUpdateCompanionBuilder =
    EncryptedHistoryCompanion Function({
      Value<String> conversationId,
      Value<String> messageId,
      Value<String> ciphertext,
      Value<int> updatedAt,
      Value<int> rowid,
    });

class $$EncryptedHistoryTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $EncryptedHistoryTable> {
  $$EncryptedHistoryTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get conversationId => $composableBuilder(
    column: $table.conversationId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get messageId => $composableBuilder(
    column: $table.messageId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get ciphertext => $composableBuilder(
    column: $table.ciphertext,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$EncryptedHistoryTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $EncryptedHistoryTable> {
  $$EncryptedHistoryTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get conversationId => $composableBuilder(
    column: $table.conversationId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get messageId => $composableBuilder(
    column: $table.messageId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get ciphertext => $composableBuilder(
    column: $table.ciphertext,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$EncryptedHistoryTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $EncryptedHistoryTable> {
  $$EncryptedHistoryTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get conversationId => $composableBuilder(
    column: $table.conversationId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get messageId =>
      $composableBuilder(column: $table.messageId, builder: (column) => column);

  GeneratedColumn<String> get ciphertext => $composableBuilder(
    column: $table.ciphertext,
    builder: (column) => column,
  );

  GeneratedColumn<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);
}

class $$EncryptedHistoryTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $EncryptedHistoryTable,
          EncryptedHistoryData,
          $$EncryptedHistoryTableFilterComposer,
          $$EncryptedHistoryTableOrderingComposer,
          $$EncryptedHistoryTableAnnotationComposer,
          $$EncryptedHistoryTableCreateCompanionBuilder,
          $$EncryptedHistoryTableUpdateCompanionBuilder,
          (
            EncryptedHistoryData,
            BaseReferences<
              _$VexoDriftDatabase,
              $EncryptedHistoryTable,
              EncryptedHistoryData
            >,
          ),
          EncryptedHistoryData,
          PrefetchHooks Function()
        > {
  $$EncryptedHistoryTableTableManager(
    _$VexoDriftDatabase db,
    $EncryptedHistoryTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$EncryptedHistoryTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$EncryptedHistoryTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$EncryptedHistoryTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> conversationId = const Value.absent(),
                Value<String> messageId = const Value.absent(),
                Value<String> ciphertext = const Value.absent(),
                Value<int> updatedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => EncryptedHistoryCompanion(
                conversationId: conversationId,
                messageId: messageId,
                ciphertext: ciphertext,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String conversationId,
                required String messageId,
                required String ciphertext,
                required int updatedAt,
                Value<int> rowid = const Value.absent(),
              }) => EncryptedHistoryCompanion.insert(
                conversationId: conversationId,
                messageId: messageId,
                ciphertext: ciphertext,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$EncryptedHistoryTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $EncryptedHistoryTable,
      EncryptedHistoryData,
      $$EncryptedHistoryTableFilterComposer,
      $$EncryptedHistoryTableOrderingComposer,
      $$EncryptedHistoryTableAnnotationComposer,
      $$EncryptedHistoryTableCreateCompanionBuilder,
      $$EncryptedHistoryTableUpdateCompanionBuilder,
      (
        EncryptedHistoryData,
        BaseReferences<
          _$VexoDriftDatabase,
          $EncryptedHistoryTable,
          EncryptedHistoryData
        >,
      ),
      EncryptedHistoryData,
      PrefetchHooks Function()
    >;
typedef $$EncryptedDraftsTableCreateCompanionBuilder =
    EncryptedDraftsCompanion Function({
      required String conversationId,
      required String ciphertext,
      required int updatedAt,
      Value<int> rowid,
    });
typedef $$EncryptedDraftsTableUpdateCompanionBuilder =
    EncryptedDraftsCompanion Function({
      Value<String> conversationId,
      Value<String> ciphertext,
      Value<int> updatedAt,
      Value<int> rowid,
    });

class $$EncryptedDraftsTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $EncryptedDraftsTable> {
  $$EncryptedDraftsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get conversationId => $composableBuilder(
    column: $table.conversationId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get ciphertext => $composableBuilder(
    column: $table.ciphertext,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$EncryptedDraftsTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $EncryptedDraftsTable> {
  $$EncryptedDraftsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get conversationId => $composableBuilder(
    column: $table.conversationId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get ciphertext => $composableBuilder(
    column: $table.ciphertext,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$EncryptedDraftsTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $EncryptedDraftsTable> {
  $$EncryptedDraftsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get conversationId => $composableBuilder(
    column: $table.conversationId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get ciphertext => $composableBuilder(
    column: $table.ciphertext,
    builder: (column) => column,
  );

  GeneratedColumn<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);
}

class $$EncryptedDraftsTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $EncryptedDraftsTable,
          EncryptedDraft,
          $$EncryptedDraftsTableFilterComposer,
          $$EncryptedDraftsTableOrderingComposer,
          $$EncryptedDraftsTableAnnotationComposer,
          $$EncryptedDraftsTableCreateCompanionBuilder,
          $$EncryptedDraftsTableUpdateCompanionBuilder,
          (
            EncryptedDraft,
            BaseReferences<
              _$VexoDriftDatabase,
              $EncryptedDraftsTable,
              EncryptedDraft
            >,
          ),
          EncryptedDraft,
          PrefetchHooks Function()
        > {
  $$EncryptedDraftsTableTableManager(
    _$VexoDriftDatabase db,
    $EncryptedDraftsTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$EncryptedDraftsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$EncryptedDraftsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$EncryptedDraftsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> conversationId = const Value.absent(),
                Value<String> ciphertext = const Value.absent(),
                Value<int> updatedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => EncryptedDraftsCompanion(
                conversationId: conversationId,
                ciphertext: ciphertext,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String conversationId,
                required String ciphertext,
                required int updatedAt,
                Value<int> rowid = const Value.absent(),
              }) => EncryptedDraftsCompanion.insert(
                conversationId: conversationId,
                ciphertext: ciphertext,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$EncryptedDraftsTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $EncryptedDraftsTable,
      EncryptedDraft,
      $$EncryptedDraftsTableFilterComposer,
      $$EncryptedDraftsTableOrderingComposer,
      $$EncryptedDraftsTableAnnotationComposer,
      $$EncryptedDraftsTableCreateCompanionBuilder,
      $$EncryptedDraftsTableUpdateCompanionBuilder,
      (
        EncryptedDraft,
        BaseReferences<
          _$VexoDriftDatabase,
          $EncryptedDraftsTable,
          EncryptedDraft
        >,
      ),
      EncryptedDraft,
      PrefetchHooks Function()
    >;
typedef $$OlmStateTableCreateCompanionBuilder =
    OlmStateCompanion Function({
      required String accountId,
      required String sealedBlob,
      Value<int> rowid,
    });
typedef $$OlmStateTableUpdateCompanionBuilder =
    OlmStateCompanion Function({
      Value<String> accountId,
      Value<String> sealedBlob,
      Value<int> rowid,
    });

class $$OlmStateTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $OlmStateTable> {
  $$OlmStateTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get accountId => $composableBuilder(
    column: $table.accountId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get sealedBlob => $composableBuilder(
    column: $table.sealedBlob,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OlmStateTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $OlmStateTable> {
  $$OlmStateTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get accountId => $composableBuilder(
    column: $table.accountId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get sealedBlob => $composableBuilder(
    column: $table.sealedBlob,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OlmStateTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $OlmStateTable> {
  $$OlmStateTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get accountId =>
      $composableBuilder(column: $table.accountId, builder: (column) => column);

  GeneratedColumn<String> get sealedBlob => $composableBuilder(
    column: $table.sealedBlob,
    builder: (column) => column,
  );
}

class $$OlmStateTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $OlmStateTable,
          OlmStateData,
          $$OlmStateTableFilterComposer,
          $$OlmStateTableOrderingComposer,
          $$OlmStateTableAnnotationComposer,
          $$OlmStateTableCreateCompanionBuilder,
          $$OlmStateTableUpdateCompanionBuilder,
          (
            OlmStateData,
            BaseReferences<_$VexoDriftDatabase, $OlmStateTable, OlmStateData>,
          ),
          OlmStateData,
          PrefetchHooks Function()
        > {
  $$OlmStateTableTableManager(_$VexoDriftDatabase db, $OlmStateTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OlmStateTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OlmStateTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OlmStateTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> accountId = const Value.absent(),
                Value<String> sealedBlob = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OlmStateCompanion(
                accountId: accountId,
                sealedBlob: sealedBlob,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String accountId,
                required String sealedBlob,
                Value<int> rowid = const Value.absent(),
              }) => OlmStateCompanion.insert(
                accountId: accountId,
                sealedBlob: sealedBlob,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OlmStateTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $OlmStateTable,
      OlmStateData,
      $$OlmStateTableFilterComposer,
      $$OlmStateTableOrderingComposer,
      $$OlmStateTableAnnotationComposer,
      $$OlmStateTableCreateCompanionBuilder,
      $$OlmStateTableUpdateCompanionBuilder,
      (
        OlmStateData,
        BaseReferences<_$VexoDriftDatabase, $OlmStateTable, OlmStateData>,
      ),
      OlmStateData,
      PrefetchHooks Function()
    >;
typedef $$OlmReceiptTableCreateCompanionBuilder =
    OlmReceiptCompanion Function({
      required String accountId,
      required String receiptId,
      required String sealedBlob,
      Value<int> rowid,
    });
typedef $$OlmReceiptTableUpdateCompanionBuilder =
    OlmReceiptCompanion Function({
      Value<String> accountId,
      Value<String> receiptId,
      Value<String> sealedBlob,
      Value<int> rowid,
    });

class $$OlmReceiptTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $OlmReceiptTable> {
  $$OlmReceiptTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get accountId => $composableBuilder(
    column: $table.accountId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get receiptId => $composableBuilder(
    column: $table.receiptId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get sealedBlob => $composableBuilder(
    column: $table.sealedBlob,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OlmReceiptTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $OlmReceiptTable> {
  $$OlmReceiptTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get accountId => $composableBuilder(
    column: $table.accountId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get receiptId => $composableBuilder(
    column: $table.receiptId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get sealedBlob => $composableBuilder(
    column: $table.sealedBlob,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OlmReceiptTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $OlmReceiptTable> {
  $$OlmReceiptTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get accountId =>
      $composableBuilder(column: $table.accountId, builder: (column) => column);

  GeneratedColumn<String> get receiptId =>
      $composableBuilder(column: $table.receiptId, builder: (column) => column);

  GeneratedColumn<String> get sealedBlob => $composableBuilder(
    column: $table.sealedBlob,
    builder: (column) => column,
  );
}

class $$OlmReceiptTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $OlmReceiptTable,
          OlmReceiptData,
          $$OlmReceiptTableFilterComposer,
          $$OlmReceiptTableOrderingComposer,
          $$OlmReceiptTableAnnotationComposer,
          $$OlmReceiptTableCreateCompanionBuilder,
          $$OlmReceiptTableUpdateCompanionBuilder,
          (
            OlmReceiptData,
            BaseReferences<
              _$VexoDriftDatabase,
              $OlmReceiptTable,
              OlmReceiptData
            >,
          ),
          OlmReceiptData,
          PrefetchHooks Function()
        > {
  $$OlmReceiptTableTableManager(_$VexoDriftDatabase db, $OlmReceiptTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OlmReceiptTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OlmReceiptTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OlmReceiptTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> accountId = const Value.absent(),
                Value<String> receiptId = const Value.absent(),
                Value<String> sealedBlob = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OlmReceiptCompanion(
                accountId: accountId,
                receiptId: receiptId,
                sealedBlob: sealedBlob,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String accountId,
                required String receiptId,
                required String sealedBlob,
                Value<int> rowid = const Value.absent(),
              }) => OlmReceiptCompanion.insert(
                accountId: accountId,
                receiptId: receiptId,
                sealedBlob: sealedBlob,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OlmReceiptTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $OlmReceiptTable,
      OlmReceiptData,
      $$OlmReceiptTableFilterComposer,
      $$OlmReceiptTableOrderingComposer,
      $$OlmReceiptTableAnnotationComposer,
      $$OlmReceiptTableCreateCompanionBuilder,
      $$OlmReceiptTableUpdateCompanionBuilder,
      (
        OlmReceiptData,
        BaseReferences<_$VexoDriftDatabase, $OlmReceiptTable, OlmReceiptData>,
      ),
      OlmReceiptData,
      PrefetchHooks Function()
    >;
typedef $$PrivateOutboxTableCreateCompanionBuilder =
    PrivateOutboxCompanion Function({
      required String accountId,
      required String clientId,
      required String wireRequest,
      Value<int> acknowledged,
      Value<int> rowid,
    });
typedef $$PrivateOutboxTableUpdateCompanionBuilder =
    PrivateOutboxCompanion Function({
      Value<String> accountId,
      Value<String> clientId,
      Value<String> wireRequest,
      Value<int> acknowledged,
      Value<int> rowid,
    });

class $$PrivateOutboxTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $PrivateOutboxTable> {
  $$PrivateOutboxTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get accountId => $composableBuilder(
    column: $table.accountId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get clientId => $composableBuilder(
    column: $table.clientId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get wireRequest => $composableBuilder(
    column: $table.wireRequest,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get acknowledged => $composableBuilder(
    column: $table.acknowledged,
    builder: (column) => ColumnFilters(column),
  );
}

class $$PrivateOutboxTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $PrivateOutboxTable> {
  $$PrivateOutboxTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get accountId => $composableBuilder(
    column: $table.accountId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get clientId => $composableBuilder(
    column: $table.clientId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get wireRequest => $composableBuilder(
    column: $table.wireRequest,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get acknowledged => $composableBuilder(
    column: $table.acknowledged,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$PrivateOutboxTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $PrivateOutboxTable> {
  $$PrivateOutboxTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get accountId =>
      $composableBuilder(column: $table.accountId, builder: (column) => column);

  GeneratedColumn<String> get clientId =>
      $composableBuilder(column: $table.clientId, builder: (column) => column);

  GeneratedColumn<String> get wireRequest => $composableBuilder(
    column: $table.wireRequest,
    builder: (column) => column,
  );

  GeneratedColumn<int> get acknowledged => $composableBuilder(
    column: $table.acknowledged,
    builder: (column) => column,
  );
}

class $$PrivateOutboxTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $PrivateOutboxTable,
          PrivateOutboxData,
          $$PrivateOutboxTableFilterComposer,
          $$PrivateOutboxTableOrderingComposer,
          $$PrivateOutboxTableAnnotationComposer,
          $$PrivateOutboxTableCreateCompanionBuilder,
          $$PrivateOutboxTableUpdateCompanionBuilder,
          (
            PrivateOutboxData,
            BaseReferences<
              _$VexoDriftDatabase,
              $PrivateOutboxTable,
              PrivateOutboxData
            >,
          ),
          PrivateOutboxData,
          PrefetchHooks Function()
        > {
  $$PrivateOutboxTableTableManager(
    _$VexoDriftDatabase db,
    $PrivateOutboxTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$PrivateOutboxTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$PrivateOutboxTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$PrivateOutboxTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> accountId = const Value.absent(),
                Value<String> clientId = const Value.absent(),
                Value<String> wireRequest = const Value.absent(),
                Value<int> acknowledged = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PrivateOutboxCompanion(
                accountId: accountId,
                clientId: clientId,
                wireRequest: wireRequest,
                acknowledged: acknowledged,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String accountId,
                required String clientId,
                required String wireRequest,
                Value<int> acknowledged = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PrivateOutboxCompanion.insert(
                accountId: accountId,
                clientId: clientId,
                wireRequest: wireRequest,
                acknowledged: acknowledged,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$PrivateOutboxTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $PrivateOutboxTable,
      PrivateOutboxData,
      $$PrivateOutboxTableFilterComposer,
      $$PrivateOutboxTableOrderingComposer,
      $$PrivateOutboxTableAnnotationComposer,
      $$PrivateOutboxTableCreateCompanionBuilder,
      $$PrivateOutboxTableUpdateCompanionBuilder,
      (
        PrivateOutboxData,
        BaseReferences<
          _$VexoDriftDatabase,
          $PrivateOutboxTable,
          PrivateOutboxData
        >,
      ),
      PrivateOutboxData,
      PrefetchHooks Function()
    >;
typedef $$PushSeenTableCreateCompanionBuilder =
    PushSeenCompanion Function({
      required String accountBinding,
      required String eventId,
      required String purpose,
      required int seenAt,
      Value<int> rowid,
    });
typedef $$PushSeenTableUpdateCompanionBuilder =
    PushSeenCompanion Function({
      Value<String> accountBinding,
      Value<String> eventId,
      Value<String> purpose,
      Value<int> seenAt,
      Value<int> rowid,
    });

class $$PushSeenTableFilterComposer
    extends Composer<_$VexoDriftDatabase, $PushSeenTable> {
  $$PushSeenTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get accountBinding => $composableBuilder(
    column: $table.accountBinding,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get eventId => $composableBuilder(
    column: $table.eventId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get purpose => $composableBuilder(
    column: $table.purpose,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get seenAt => $composableBuilder(
    column: $table.seenAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$PushSeenTableOrderingComposer
    extends Composer<_$VexoDriftDatabase, $PushSeenTable> {
  $$PushSeenTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get accountBinding => $composableBuilder(
    column: $table.accountBinding,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get eventId => $composableBuilder(
    column: $table.eventId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get purpose => $composableBuilder(
    column: $table.purpose,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get seenAt => $composableBuilder(
    column: $table.seenAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$PushSeenTableAnnotationComposer
    extends Composer<_$VexoDriftDatabase, $PushSeenTable> {
  $$PushSeenTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get accountBinding => $composableBuilder(
    column: $table.accountBinding,
    builder: (column) => column,
  );

  GeneratedColumn<String> get eventId =>
      $composableBuilder(column: $table.eventId, builder: (column) => column);

  GeneratedColumn<String> get purpose =>
      $composableBuilder(column: $table.purpose, builder: (column) => column);

  GeneratedColumn<int> get seenAt =>
      $composableBuilder(column: $table.seenAt, builder: (column) => column);
}

class $$PushSeenTableTableManager
    extends
        RootTableManager<
          _$VexoDriftDatabase,
          $PushSeenTable,
          PushSeenData,
          $$PushSeenTableFilterComposer,
          $$PushSeenTableOrderingComposer,
          $$PushSeenTableAnnotationComposer,
          $$PushSeenTableCreateCompanionBuilder,
          $$PushSeenTableUpdateCompanionBuilder,
          (
            PushSeenData,
            BaseReferences<_$VexoDriftDatabase, $PushSeenTable, PushSeenData>,
          ),
          PushSeenData,
          PrefetchHooks Function()
        > {
  $$PushSeenTableTableManager(_$VexoDriftDatabase db, $PushSeenTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$PushSeenTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$PushSeenTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$PushSeenTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> accountBinding = const Value.absent(),
                Value<String> eventId = const Value.absent(),
                Value<String> purpose = const Value.absent(),
                Value<int> seenAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PushSeenCompanion(
                accountBinding: accountBinding,
                eventId: eventId,
                purpose: purpose,
                seenAt: seenAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String accountBinding,
                required String eventId,
                required String purpose,
                required int seenAt,
                Value<int> rowid = const Value.absent(),
              }) => PushSeenCompanion.insert(
                accountBinding: accountBinding,
                eventId: eventId,
                purpose: purpose,
                seenAt: seenAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$PushSeenTableProcessedTableManager =
    ProcessedTableManager<
      _$VexoDriftDatabase,
      $PushSeenTable,
      PushSeenData,
      $$PushSeenTableFilterComposer,
      $$PushSeenTableOrderingComposer,
      $$PushSeenTableAnnotationComposer,
      $$PushSeenTableCreateCompanionBuilder,
      $$PushSeenTableUpdateCompanionBuilder,
      (
        PushSeenData,
        BaseReferences<_$VexoDriftDatabase, $PushSeenTable, PushSeenData>,
      ),
      PushSeenData,
      PrefetchHooks Function()
    >;

class $VexoDriftDatabaseManager {
  final _$VexoDriftDatabase _db;
  $VexoDriftDatabaseManager(this._db);
  $$PostsTableTableManager get posts =>
      $$PostsTableTableManager(_db, _db.posts);
  $$FeedMembersTableTableManager get feedMembers =>
      $$FeedMembersTableTableManager(_db, _db.feedMembers);
  $$FeedCursorsTableTableManager get feedCursors =>
      $$FeedCursorsTableTableManager(_db, _db.feedCursors);
  $$DraftsTableTableManager get drafts =>
      $$DraftsTableTableManager(_db, _db.drafts);
  $$SignalQueueTableTableManager get signalQueue =>
      $$SignalQueueTableTableManager(_db, _db.signalQueue);
  $$PreferenceEntriesTableTableManager get preferenceEntries =>
      $$PreferenceEntriesTableTableManager(_db, _db.preferenceEntries);
  $$KvEntriesTableTableManager get kvEntries =>
      $$KvEntriesTableTableManager(_db, _db.kvEntries);
  $$AnnouncementSeenTableTableManager get announcementSeen =>
      $$AnnouncementSeenTableTableManager(_db, _db.announcementSeen);
  $$WeatherCacheTableTableManager get weatherCache =>
      $$WeatherCacheTableTableManager(_db, _db.weatherCache);
  $$EncryptedHistoryTableTableManager get encryptedHistory =>
      $$EncryptedHistoryTableTableManager(_db, _db.encryptedHistory);
  $$EncryptedDraftsTableTableManager get encryptedDrafts =>
      $$EncryptedDraftsTableTableManager(_db, _db.encryptedDrafts);
  $$OlmStateTableTableManager get olmState =>
      $$OlmStateTableTableManager(_db, _db.olmState);
  $$OlmReceiptTableTableManager get olmReceipt =>
      $$OlmReceiptTableTableManager(_db, _db.olmReceipt);
  $$PrivateOutboxTableTableManager get privateOutbox =>
      $$PrivateOutboxTableTableManager(_db, _db.privateOutbox);
  $$PushSeenTableTableManager get pushSeen =>
      $$PushSeenTableTableManager(_db, _db.pushSeen);
}
